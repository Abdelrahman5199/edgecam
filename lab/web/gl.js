// WebGL2 renderer: shadow map, physically based materials, HDR target, bloom, tone mapping.
import { M, V, CCTV, TEAMS, HALF } from './sim.js';
import { carMeshes, personMesh, worldMesh, signAtlas, hex } from './world.js';
const LIN = c => c.map(v => (v / 255) ** 2.2);
const VS = `#version 300 es
layout(location=0) in vec3 aP;layout(location=1) in vec3 aN;layout(location=2) in vec4 aC;layout(location=3) in float aM;
uniform mat4 uVP,uM;out vec3 wP,wN,lP,lN;out vec4 vC;flat out int mat;
void main(){vec4 p=uM*vec4(aP,1.);wP=p.xyz;wN=mat3(uM)*aN;lP=aP;lN=aN;vC=aC;mat=int(aM+.5);gl_Position=uVP*p;}`;
const SKY = `
uniform vec3 uTop,uHor,uSun,uSunC;uniform float uNight,uCloud,uTime;
float h2(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
float ns(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h2(i),h2(i+vec2(1,0)),f.x),mix(h2(i+vec2(0,1)),h2(i+1.),f.x),f.y);}
float fbm(vec2 p){float a=.5,s=0.;for(int i=0;i<4;i++){s+=a*ns(p);p=p*2.03+17.;a*=.5;}return s;}
vec3 sky(vec3 d,float full){
 float h=max(d.y,0.);vec3 c=mix(uHor,uTop,pow(h,.5));
 float s=max(dot(d,uSun),0.);c+=uSunC*(pow(s,8.)*.035+pow(s,350.)*.5*(1.-uCloud));
 if(d.y>.01){vec2 p=d.xz/(d.y+.16);float n=full>.5?fbm(p*1.25+uTime*.002):ns(p*1.6)*.55+ns(p*3.7)*.3;
  float k=smoothstep(.62-uCloud*.42,.86-uCloud*.3,n)*smoothstep(.0,.16,d.y);
  c=mix(c,mix(uHor*1.15+uSunC*.05,uHor*.62,smoothstep(.55,.95,n)),k*.85);
  if(uNight>.5&&full>.5&&uCloud<.6){vec2 g=d.xz/(d.y+.4)*90.;float r=h2(floor(g));c+=step(.988,r)*(1.-k)*smoothstep(.35,.0,length(fract(g)-.5))*.5;}}
 return c;}`;
const FS = `#version 300 es
precision highp float;precision highp int;precision highp sampler2DShadow;
in vec3 wP,wN,lP,lN;in vec4 vC;flat in int mat;out vec4 o;
uniform vec3 uCam,uP1,uP2;uniform float uWet,uBrake,uExpNo;uniform mat4 uSVP;uniform sampler2DShadow uSh;uniform sampler2D uSign;
uniform vec4 uCars[10];uniform vec3 uLamp[8];uniform int uNC;
${SKY}
float shadow(vec3 n){vec4 p=uSVP*vec4(wP+n*.06,1.);vec3 q=p.xyz*.5+.5;if(any(lessThan(q,vec3(.01)))||any(greaterThan(q,vec3(.99))))return 1.;
 float s=0.;for(int x=-1;x<=1;x++)for(int y=-1;y<=1;y++)s+=texture(uSh,vec3(q.xy+vec2(x,y)*.00055,q.z-.0012));return s/9.;}
float ggx(float nh,float r){float a=r*r;a*=a;float d=nh*nh*(a-1.)+1.;return a/(3.1416*d*d);}
void main(){
 vec3 N=normalize(wN),Vw=normalize(uCam-wP);if(dot(N,Vw)<0.)N=-N;
 float dist=length(uCam-wP);vec3 al=pow(vC.rgb,vec3(2.2)),em=vec3(0);float ro=.8,f0=.04,cc=0.,ao=1.,met=0.;
 float near=1.-smoothstep(25.,110.,dist);
 if(mat==1){float d=(vC.r-.5)*${(HALF * 2).toFixed(1)},c=(vC.g-.502)*.064;
  float g=ns(wP.xz*14.)*.5+ns(wP.xz*37.)*.5,b=fbm(wP.xz*.11);al=vec3(.062,.063,.066)*(.8+.42*b)*(1.+(g-.5)*.7*near);
  float line=clamp(c*420.,-4.6,4.6);float w=smoothstep(3.2,.4,abs(abs(d-line*.9)-.75));al*=1.-.42*w;
  al*=1.-.12*step(.93,ns(vec2(wP.x*.05,floor(d*.29))));
  al=mix(al,vec3(.62),smoothstep(.03,.0,abs(abs(d)-6.62)-.075)*.92);
  ro=.86-.1*w;float pud=smoothstep(.5,.66,fbm(wP.xz*.16+3.));ro=mix(ro,mix(.3,.06,pud),uWet);al*=1.-.45*uWet;f0=mix(.04,.05,uWet);
  if(uWet>.5)N=normalize(N+vec3(ns(wP.xz*9.+uTime*3.)-.5,0.,ns(wP.zx*9.-uTime*2.)-.5)*.045*near);
 }else if(mat==2){float g=ns(wP.xz*5.),b=fbm(wP.xz*.045),m=step(.5,fract((wP.x+wP.z*.35)*.07));
  al*=(.62+.5*b)*(.86+.2*m)*(1.+(g-.5)*.45*near+(ns(wP.xz*26.)-.5)*.5*near);al=mix(al,vec3(.17,.14,.06),smoothstep(.62,.8,b)*.45);ro=.95;al*=1.-.3*uWet;
 }else if(mat==3){al=uP1;float z=abs(lP.z);
  if(abs(lN.y)>.5&&lP.y>.5&&z<.34&&z>.09)al=uP2;if(abs(lN.z)>.45&&abs(lP.x)<2.&&lP.y<.33+.05*lP.x)al=uP2;if(lP.y>1.25)al=uP2;
  if(lP.y<.2)al=vec3(.015);
  float seam=min(min(abs(lP.x-.98),abs(lP.x+.42)),1.);if(seam<.008&&lP.y>.28&&abs(lN.z)>.5)al*=.25;
  ro=.34;cc=1.;ao=smoothstep(.1,.55,lP.y)*.6+.4;
 }else if(mat==4){bool cab=lP.y>.8&&abs(lP.x)<2.&&abs(lP.z)<.9&&lP.y<1.3;
  if(cab&&abs(lN.y)>.86&&lP.x<.12&&lP.x>-1.02){al=abs(lP.z)<.34&&abs(lP.z)>.09?uP2:uP1;ro=.34;cc=1.;}
  else if(cab&&(abs(lP.x+.42)<.05||lP.x<-1.45)&&abs(lN.y)<.86){al=uP1*.9;ro=.35;cc=1.;}
  else{al=vec3(.012,.015,.02);ro=.08;cc=1.;}
 }else if(mat==5){al=vec3(.7);cc=1.;em=vec3(1.,.93,.8)*mix(.8,14.,max(uNight,uWet*.5));
 }else if(mat==6){em=vec3(1.,.03,.015)*(.35+uNight*.8+uBrake*7.);
 }else if(mat==7){vec2 p=vec2(lP.x*1.75,floor(lP.z*1.05));vec2 c=floor(p),f=fract(p)-.5;float y=fract((lP.y-1.6)/.62);float r=h2(c+7.);
  float hy=(lP.y+lP.z*.6526)-floor((lP.y+lP.z*.6526));vec3 a=r<.26?vec3(.5,.5,.48):r<.44?vec3(.03,.05,.13):r<.58?vec3(.36,.03,.035):r<.7?vec3(.16,.17,.19):r<.8?vec3(.35,.25,.13):r<.88?vec3(.05,.17,.32):r<.94?vec3(.5,.34,.04):vec3(.07,.18,.1);al=mix(vec3(.04,.05,.08),a*(.7+.5*h2(c+11.)),step(.14,h2(c+3.)));
  if(abs(f.x)>.4)al*=.12;if(y>.72&&abs(f.x)<.2)al=vec3(.3,.17,.1);ao=.75;
 }else if(mat==8){al*=.72+.6*ns(lP.xz*2.6+lP.y*2.);ro=.9;N=normalize(N+(vec3(ns(lP.xy*3.),ns(lP.yz*3.),ns(lP.zx*3.))-.5)*.9);
 }else if(mat==9){ro=.38;met=.75;f0=.5;
 }else if(mat==10){al=pow(texture(uSign,vC.rg).rgb,vec3(2.2))*.85;ro=.45;if(!gl_FrontFacing)al=vec3(.3);em=al*uNight*.5;
 }else if(mat==11){em=vec3(1.,.96,.86)*mix(.3,26.,uNight);
 }else if(mat==12){ro=.82;al*=.8;if(abs(length(lP.xy)-.309)<.006)al=vec3(.75,.6,.05);
 }else if(mat==13){al*=.7+.5*fbm(wP.xz*.02);ro=1.;}
 bool gnd=mat==1||mat==2||(mat==0&&wP.y<.09);
 if(gnd)for(int i=0;i<uNC;i++){vec2 q=wP.xz-uCars[i].xy;if(dot(q,q)<16.){vec2 l=abs(vec2(q.x*uCars[i].z+q.y*uCars[i].w,-q.x*uCars[i].w+q.y*uCars[i].z))-vec2(2.05,.82);ao*=mix(.2,1.,smoothstep(-.25,.55,length(max(l,0.))+min(max(l.x,l.y),0.)));}}
 float nv=max(dot(N,Vw),.001);vec3 R=reflect(-Vw,N);
 vec3 spc=vec3(f0)*(1.-met)+al*met;vec3 dif=al*(1.-met);vec3 c=vec3(0);
 float sh=shadow(N);float nl=max(dot(N,uSun),0.);vec3 H=normalize(Vw+uSun);
 c+=uSunC*nl*sh*(dif+spc*ggx(max(dot(N,H),0.),max(ro,.12))*.25);if(cc>0.)c+=uSunC*nl*sh*ggx(max(dot(N,H),0.),.1)*.012;
 if(mat==8||mat==2)c+=uSunC*al*sh*pow(max(dot(-Vw,uSun),0.),3.)*.35;
 vec3 up=mix(uHor,uTop,.35);c+=dif*ao*mix(up*.42+vec3(.05,.055,.03)*(1.-uNight),up*1.15,N.y*.5+.5);
 float fr=pow(1.-nv,5.);vec3 envd=normalize(R);vec3 env=envd.y>-.02?sky(vec3(envd.x,abs(envd.y),envd.z),0.):mix(uHor*.35,vec3(.05)*(1.-uNight*.8),.7);
 if(cc>0.||mat==9){float hz=smoothstep(-.03,.05,envd.y)*smoothstep(.22,.1,envd.y);env=mix(env,uHor*.22,hz*.8);}
 c+=env*ao*(spc+(1.-spc)*fr*(1.-ro*.85))*(1.-ro*.65);if(cc>0.)c+=env*ao*(.03+.62*fr);
 if(uNight>.5){for(int i=0;i<8;i++){vec3 L=uLamp[i]-wP;float d2=dot(L,L);L/=sqrt(d2);float a=820./(d2+260.)*smoothstep(.12,.55,L.y);float n=max(dot(N,L),0.);vec3 h=normalize(L+Vw);c+=vec3(1.,.95,.84)*a*n*(dif+spc*ggx(max(dot(N,h),0.),max(ro,.14))*.12);if(cc>0.)c+=vec3(1.,.95,.84)*a*n*ggx(max(dot(N,h),0.),.13)*.012;}}
 if(uNight>.5||uWet>.5)for(int i=0;i<uNC;i++){vec2 q=wP.xz-uCars[i].xy;float f=dot(q,uCars[i].zw)-2.2,s=abs(dot(q,vec2(-uCars[i].w,uCars[i].z)));if(f>.1&&f<60.){float a=smoothstep(.36,.08,s/(f+3.))*smoothstep(0.,2.5,f)*7./(9.+f*f*.035)*exp(-wP.y*.5);c+=vec3(1.,.93,.78)*a*al*(uNight>.5?.7:.12)*max(.25,N.y);}}
 c+=em;float fg=1.-exp(-dist*(.0005+uWet*.0026));c=mix(c,uHor*.92,fg*(mat==11?.2:1.));o=vec4(c,1.);}`;
const QUAD = `#version 300 es
out vec2 u;void main(){vec2 p=vec2((gl_VertexID<<1)&2,gl_VertexID&2);u=p;gl_Position=vec4(p*2.-1.,.99999,1.);}`;
const SKYFS = `#version 300 es
precision highp float;in vec2 u;out vec4 o;uniform mat4 uInv;uniform vec3 uCam;${SKY}
void main(){vec4 p=uInv*vec4(u*2.-1.,1.,1.);o=vec4(sky(normalize(p.xyz/p.w-uCam),1.),1.);}`;
const BLUR = `#version 300 es
precision highp float;in vec2 u;out vec4 o;uniform sampler2D uT;uniform vec2 uD;uniform float uCut;
void main(){vec3 s=vec3(0);float w[5]=float[](.227,.194,.121,.054,.016);for(int i=-4;i<=4;i++){vec3 c=texture(uT,u+uD*float(i)*1.4).rgb;if(uCut>0.){float l=max(c.r,max(c.g,c.b));c=min(c,vec3(30.))*smoothstep(uCut,uCut*2.2,l);}s+=c*w[abs(i)];}o=vec4(s,1.);}`;
const POST = `#version 300 es
precision highp float;in vec2 u;out vec4 o;uniform sampler2D uT,uB;uniform float uExp,uBl,uSeed,uVig;
vec3 aces(vec3 x){return clamp((x*(2.51*x+.03))/(x*(2.43*x+.59)+.14),0.,1.);}
void main(){vec3 c=texture(uT,u).rgb+texture(uB,u).rgb*uBl;c=aces(c*uExp);c=pow(c,vec3(1./2.2));c=mix(c,c*c*(3.-2.*c),.28);c=mix(vec3(dot(c,vec3(.3,.59,.11))),c,1.08);
 vec2 q=u-.5;c*=1.-dot(q,q)*uVig;c+=(fract(sin(dot(gl_FragCoord.xy+uSeed,vec2(12.9898,78.233)))*43758.5453)-.5)*.018;o=vec4(c,1.);}`;
const PV = `#version 300 es
layout(location=0) in vec4 aP;layout(location=1) in vec4 aC;uniform mat4 uVP;uniform vec3 uR,uU;out vec2 u;out vec4 c;
void main(){vec2 k=vec2(gl_VertexID==1||gl_VertexID==3?1.:-1.,gl_VertexID>1?1.:-1.);u=k;c=aC;gl_Position=uVP*vec4(aP.xyz+(uR*k.x+uU*k.y)*aP.w,1.);}`;
const PF = `#version 300 es
precision highp float;in vec2 u;in vec4 c;out vec4 o;void main(){float a=smoothstep(1.,.1,length(u))*c.a;if(a<.004)discard;o=vec4(c.rgb,a);}`;
const RV = `#version 300 es
uniform mat4 uVP;uniform vec3 uCam;uniform float uTime;out float a;
float h(float n){return fract(sin(n)*43758.5453);}
void main(){float i=float(gl_VertexID/2);bool top=(gl_VertexID&1)==1;vec3 p=vec3(h(i),h(i+.3),h(i+.7))*vec3(44.,22.,44.);p.y-=uTime*21.;p.x-=uTime*2.;
 p=mod(p-uCam,vec3(44.,22.,44.))-vec3(22.,11.,22.)+uCam;if(top)p+=vec3(.05,.62,0.);a=smoothstep(22.,6.,distance(p,uCam))*(top?.1:.42);gl_Position=uVP*vec4(p,1.);}`;
const RF = `#version 300 es
precision highp float;in float a;out vec4 o;uniform float uL;void main(){o=vec4(vec3(uL),a);}`;

export const LIGHT = {
  day: { sun: [.42, .74, .52], sc: [3.5, 3.2, 2.75], top: [.07, .2, .56], hor: [.46, .62, .84], cloud: .25, night: 0, exp: .8 },
  sunset: { sun: [-.72, .2, .55], sc: [4.4, 2.1, .85], top: [.12, .17, .38], hor: [1.0, .52, .3], cloud: .42, night: 0, exp: 1 },
  night: { sun: [.3, .8, .4], sc: [.035, .045, .075], top: [.004, .007, .02], hor: [.022, .03, .055], cloud: .2, night: 1, exp: 1.15 },
};
export class Renderer {
  constructor(canvas, race) {
    const gl = this.gl = canvas.getContext('webgl2', { antialias: false, alpha: false, powerPreference: 'high-performance' });
    if (!gl) throw Error('WebGL2');
    this.canvas = canvas; this.race = race;
    this.hdr = !!gl.getExtension('EXT_color_buffer_float') || !!gl.getExtension('EXT_color_buffer_half_float');
    gl.getExtension('OES_texture_float_linear');
    this.main = this.program(VS, FS); this.depth = this.program(VS, '#version 300 es\nprecision mediump float;out vec4 o;void main(){o=vec4(1.);}');
    this.skyP = this.program(QUAD, SKYFS); this.blurP = this.program(QUAD, BLUR); this.postP = this.program(QUAD, POST); this.partP = this.program(PV, PF); this.rainP = this.program(RV, RF);
    const w = worldMesh(race.track), c = carMeshes(), p = personMesh();
    this.lamps = w.lamps;
    this.world = this.mesh(w); this.body = this.mesh(c.body); this.wheel = this.mesh(c.wheel); this.torso = this.mesh(p.torso); this.leg = this.mesh(p.leg);
    this.sign = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, this.sign);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, signAtlas()); gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    this.SH = 2048; this.shTex = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, this.shTex);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.DEPTH_COMPONENT24, this.SH, this.SH);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    this.shFb = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, this.shFb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, this.shTex, 0);
    this.empty = gl.createVertexArray();
    this.pvao = gl.createVertexArray(); this.pbuf = gl.createBuffer(); gl.bindVertexArray(this.pvao); gl.bindBuffer(gl.ARRAY_BUFFER, this.pbuf);
    for (let i = 0; i < 2; i++) { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, 4, gl.FLOAT, false, 32, i * 16); gl.vertexAttribDivisor(i, 1); }
    this.parts = [];
    this.feedT = this.target(CCTV.w, CCTV.h);
    this.feedOut = this.plain(CCTV.w, CCTV.h, false);
    this.pbo = gl.createBuffer(); gl.bindBuffer(gl.PIXEL_PACK_BUFFER, this.pbo); gl.bufferData(gl.PIXEL_PACK_BUFFER, CCTV.w * CCTV.h * 4, gl.STREAM_READ); gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
    this.view = null; this.light = 'day'; this.wet = false; this.clock = 0;
    this.feedVP = M.mul(M.persp(CCTV.fov, CCTV.w / CCTV.h, .5, 1500), M.look(CCTV.eye, CCTV.at));
  }
  program(vs, fs) {
    const gl = this.gl, p = gl.createProgram();
    for (const [t, s] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) { const h = gl.createShader(t); gl.shaderSource(h, s); gl.compileShader(h); gl.attachShader(p, h); if (!gl.getShaderParameter(h, gl.COMPILE_STATUS) && !gl.isContextLost()) throw Error(gl.getShaderInfoLog(h)); }
    gl.linkProgram(p); if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(p));
    const u = {}; for (let i = 0, n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i < n; i++) { const a = gl.getActiveUniform(p, i), k = a.name.replace('[0]', ''); u[k] = gl.getUniformLocation(p, a.name); }
    return { p, u };
  }
  mesh(g) {
    const gl = this.gl, vao = gl.createVertexArray(); gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, g.vertices, gl.STATIC_DRAW);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, g.indices, gl.STATIC_DRAW);
    [[3, gl.FLOAT, false, 0], [3, gl.FLOAT, false, 12], [4, gl.UNSIGNED_BYTE, true, 24], [1, gl.FLOAT, false, 28]].forEach(([n, t, z, o], i) => { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, n, t, z, 32, o); });
    gl.bindVertexArray(null);
    return { vao, n: g.count };
  }
  plain(w, h, hdr = this.hdr) {
    const gl = this.gl, t = gl.createTexture(), f = gl.createFramebuffer(); gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texStorage2D(gl.TEXTURE_2D, 1, hdr ? gl.RGBA16F : gl.RGBA8, w, h);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    gl.bindFramebuffer(gl.FRAMEBUFFER, f); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
    return { t, f, w, h };
  }
  target(w, h) {
    const gl = this.gl, f = gl.createFramebuffer(), c = gl.createRenderbuffer(), d = gl.createRenderbuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, f);
    gl.bindRenderbuffer(gl.RENDERBUFFER, c); gl.renderbufferStorageMultisample(gl.RENDERBUFFER, 4, this.hdr ? gl.RGBA16F : gl.RGBA8, w, h); gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, c);
    gl.bindRenderbuffer(gl.RENDERBUFFER, d); gl.renderbufferStorageMultisample(gl.RENDERBUFFER, 4, gl.DEPTH_COMPONENT24, w, h); gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, d);
    const bw = Math.max(1, w >> 2), bh = Math.max(1, h >> 2);
    return { f, c, d, w, h, res: this.plain(w, h), b: [this.plain(bw, bh), this.plain(bw, bh)] };
  }
  free(t) { const gl = this.gl; for (const p of [t.res, ...t.b]) { gl.deleteTexture(p.t); gl.deleteFramebuffer(p.f); } gl.deleteRenderbuffer(t.c); gl.deleteRenderbuffer(t.d); gl.deleteFramebuffer(t.f); }
  resize(w, h) { if (this.view && this.view.w === w && this.view.h === h) return; if (this.view) this.free(this.view); this.canvas.width = w; this.canvas.height = h; this.view = this.target(w, h); }
  objects(u, colours) {
    const gl = this.gl, r = this.race, T = r.track, I = M.place(0, 0, 0, 0), draw = (m, x) => { gl.uniformMatrix4fv(u.uM, false, x); gl.bindVertexArray(m.vao); gl.drawElements(gl.TRIANGLES, m.n, gl.UNSIGNED_INT, 0); };
    draw(this.world, I);
    for (const c of r.cars) {
      const p = T.pose(c.s, c.d), a = p.a + c.psi;
      if (colours) { gl.uniform3fv(u.uP1, LIN(hex(TEAMS[c.i][1]))); gl.uniform3fv(u.uP2, LIN(hex(TEAMS[c.i][2]))); gl.uniform1f(u.uBrake, c.brake || c.stopAt !== null && c.v < 1 ? 1 : 0); }
      const m = M.place(p.x, 0, p.z, a, c.roll); draw(this.body, m);
      for (const [x, z] of [[1.38, .87], [1.38, -.87], [-1.38, .87], [-1.38, -.87]]) {
        const st = x > 0 ? c.steer * .3 : 0, q = -c.spin * (z > 0 ? 1 : -1), co = Math.cos(q), si = Math.sin(q);
        const flip = M.place(x, .33, z, st + (z > 0 ? 0 : Math.PI)), rot = new Float32Array([co, si, 0, 0, -si, co, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]); draw(this.wheel, M.mul(M.mul(m, flip), rot));
      }
    }
    if (r.person) { const p = r.person, m = M.place(p.x, 0, p.z, 0); draw(this.torso, m); for (const s of [-1, 1]) { const a = Math.sin(p.phase) * .55 * s, co = Math.cos(a), si = Math.sin(a); draw(this.leg, M.mul(M.place(p.x, .94, p.z + s * .1, 0), new Float32Array([co, si, 0, 0, -si, co, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]))); } }
    gl.bindVertexArray(null);
  }
  env(u, L) {
    const gl = this.gl, wet = this.wet, g = wet ? .45 : 1, grey = c => { const l = (c[0] + c[1] + c[2]) / 3; return wet ? c.map(v => v * .35 + l * .45) : c; };
    gl.uniform3fv(u.uTop, grey(L.top)); gl.uniform3fv(u.uHor, grey(L.hor)); gl.uniform3fv(u.uSun, V.norm(L.sun)); gl.uniform3fv(u.uSunC, V.mul(L.sc, wet ? .3 * g : 1));
    gl.uniform1f(u.uNight, L.night); gl.uniform1f(u.uCloud, wet ? .95 : L.cloud); gl.uniform1f(u.uTime, this.clock);
  }
  scene(T, eye, at, fov, focus) {
    const gl = this.gl, L = LIGHT[this.light], sun = V.norm(L.sun), R = 62;
    const cars = this.race.cars.map(c => { const p = this.race.track.pose(c.s, c.d), a = p.a + c.psi; return [p.x, p.z, Math.cos(a), Math.sin(a)]; }).flat();
    // Shadow map, snapped to whole texels so that edges do not shimmer
    const lv = M.look(V.mul(sun, 260), [0, 0, 0]), tx = 2 * R / this.SH, f = [0, 1].map(r => lv[r] * focus[0] + lv[4 + r] * focus[1] + lv[8 + r] * focus[2]).map(v => Math.round(v / tx) * tx);
    lv[12] -= f[0]; lv[13] -= f[1];
    const svp = M.mul(M.ortho(R, 10, 620), lv);
    gl.enable(gl.DEPTH_TEST); gl.disable(gl.BLEND); gl.depthMask(true);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.shFb); gl.viewport(0, 0, this.SH, this.SH); gl.clear(gl.DEPTH_BUFFER_BIT);
    if (!L.night) { gl.useProgram(this.depth.p); gl.uniformMatrix4fv(this.depth.u.uVP, false, svp); this.objects(this.depth.u, false); }
    const view = M.look(eye, at), vp = M.mul(M.persp(fov, T.w / T.h, .35, 1500), view);
    gl.bindFramebuffer(gl.FRAMEBUFFER, T.f); gl.viewport(0, 0, T.w, T.h); gl.clear(gl.DEPTH_BUFFER_BIT | gl.COLOR_BUFFER_BIT);
    const { p, u } = this.main; gl.useProgram(p); this.env(u, L);
    gl.uniformMatrix4fv(u.uVP, false, vp); gl.uniformMatrix4fv(u.uSVP, false, svp); gl.uniform3fv(u.uCam, eye); gl.uniform1f(u.uWet, this.wet ? 1 : 0);
    gl.uniform4fv(u.uCars, cars); gl.uniform1i(u.uNC, this.race.cars.length);
    gl.uniform3fv(u.uLamp, [...this.lamps].sort((a, b) => (a[0] - focus[0]) ** 2 + (a[2] - focus[2]) ** 2 - (b[0] - focus[0]) ** 2 - (b[2] - focus[2]) ** 2).slice(0, 8).flat());
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.shTex); gl.uniform1i(u.uSh, 0); gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, this.sign); gl.uniform1i(u.uSign, 1); gl.activeTexture(gl.TEXTURE0);
    this.objects(u, true);
    // Sky, behind everything
    gl.depthFunc(gl.LEQUAL); gl.useProgram(this.skyP.p); this.env(this.skyP.u, L); gl.uniform3fv(this.skyP.u.uCam, eye); gl.uniformMatrix4fv(this.skyP.u.uInv, false, invert(vp)); gl.bindVertexArray(this.empty); gl.drawArrays(gl.TRIANGLES, 0, 3); gl.depthFunc(gl.LESS);
    gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA); gl.depthMask(false);
    if (this.parts.length) {
      const l = L.night ? .22 : this.light === 'sunset' ? .8 : .95, a = new Float32Array(this.parts.length * 8);
      [...this.parts].sort((p, q) => dist2(q, eye) - dist2(p, eye)).forEach((q, i) => a.set([q.x, q.y, q.z, q.r, q.c * l, q.c * l, q.c * l * 1.03, q.a * q.life / q.max], i * 8));
      gl.useProgram(this.partP.p); gl.uniformMatrix4fv(this.partP.u.uVP, false, vp); gl.uniform3f(this.partP.u.uR, view[0], view[4], view[8]); gl.uniform3f(this.partP.u.uU, view[1], view[5], view[9]);
      gl.bindVertexArray(this.pvao); gl.bindBuffer(gl.ARRAY_BUFFER, this.pbuf); gl.bufferData(gl.ARRAY_BUFFER, a, gl.STREAM_DRAW); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, this.parts.length);
    }
    if (this.wet) { gl.useProgram(this.rainP.p); gl.uniformMatrix4fv(this.rainP.u.uVP, false, vp); gl.uniform3fv(this.rainP.u.uCam, eye); gl.uniform1f(this.rainP.u.uTime, this.clock); gl.uniform1f(this.rainP.u.uL, L.night ? .35 : .9); gl.bindVertexArray(this.empty); gl.drawArrays(gl.LINES, 0, 5200); }
    gl.depthMask(true); gl.disable(gl.BLEND); gl.disable(gl.DEPTH_TEST);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, T.f); gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, T.res.f); gl.blitFramebuffer(0, 0, T.w, T.h, 0, 0, T.w, T.h, gl.COLOR_BUFFER_BIT, gl.NEAREST);
    return vp;
  }
  post(T, out, w, h, vig) {
    const gl = this.gl, L = LIGHT[this.light], pass = (src, dst, d, cut) => { gl.bindFramebuffer(gl.FRAMEBUFFER, dst.f); gl.viewport(0, 0, dst.w, dst.h); gl.useProgram(this.blurP.p); gl.bindTexture(gl.TEXTURE_2D, src.t); gl.uniform1i(this.blurP.u.uT, 0); gl.uniform2f(this.blurP.u.uD, d[0] / dst.w, d[1] / dst.h); gl.uniform1f(this.blurP.u.uCut, cut); gl.drawArrays(gl.TRIANGLES, 0, 3); };
    gl.bindVertexArray(this.empty); gl.activeTexture(gl.TEXTURE0);
    pass(T.res, T.b[0], [1, 0], L.night ? .9 : 1.7); pass(T.b[0], T.b[1], [0, 1], 0); pass(T.b[1], T.b[0], [2, 0], 0); pass(T.b[0], T.b[1], [0, 2], 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, out); gl.viewport(0, 0, w, h); const { p, u } = this.postP; gl.useProgram(p);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, T.b[1].t); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, T.res.t);
    gl.uniform1i(u.uT, 0); gl.uniform1i(u.uB, 1); gl.uniform1f(u.uExp, L.exp); gl.uniform1f(u.uBl, .32); gl.uniform1f(u.uSeed, this.clock * 60 % 97); gl.uniform1f(u.uVig, vig); gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
  particles(dt) {
    const T = this.race.track, add = (x, y, z, vx, vz, r, a, c, max) => this.parts.length < 420 && this.parts.push({ x, y, z, vx, vy: .8 + Math.random(), vz, r, a, c, max, life: max });
    for (const c of this.race.cars) {
      const p = T.pose(c.s, c.d), a = p.a + c.psi, bx = p.x - Math.cos(a) * 2.1, bz = p.z - Math.sin(a) * 2.1, j = () => Math.random() - .5;
      if (this.wet && c.v > 15 && Math.random() < dt * 24) add(bx + j(), .35, bz + j(), Math.cos(a) * c.v * .45, Math.sin(a) * c.v * .45, .5, .17, .85, .8);
      if (c.stopAt !== null && c.brake && c.v > 8 && Math.random() < dt * 60) add(bx + j(), .25, bz + j(), Math.cos(a) * c.v * .2, Math.sin(a) * c.v * .2, .4, .4, .85, 1.3);
      if (Math.abs(c.d) > HALF + .8 && c.v > 5 && Math.random() < dt * 40) add(bx + j(), .2, bz + j(), Math.cos(a) * c.v * .3, Math.sin(a) * c.v * .3, .4, .3, .45, 1);
    }
    for (const q of this.parts) { q.life -= dt; q.x += q.vx * dt; q.y += q.vy * dt; q.z += q.vz * dt; q.vx *= 1 - dt * 1.6; q.vz *= 1 - dt * 1.6; q.r += dt * 1.7; }
    this.parts = this.parts.filter(q => q.life > 0);
  }
  draw(cam) { this.scene(this.view, cam.eye, cam.at, cam.fov, cam.focus); this.post(this.view, null, this.view.w, this.view.h, .55); }
  // The trackside camera. Pixels arrive on the next call, so the GPU never stalls.
  feedDraw() {
    const gl = this.gl; this.scene(this.feedT, CCTV.eye, CCTV.at, CCTV.fov, [0, 0, 0]); this.post(this.feedT, this.feedOut.f, CCTV.w, CCTV.h, .25);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.feedOut.f); gl.bindBuffer(gl.PIXEL_PACK_BUFFER, this.pbo); gl.readPixels(0, 0, CCTV.w, CCTV.h, gl.RGBA, gl.UNSIGNED_BYTE, 0); gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
  }
  feedRead(dst) { const gl = this.gl; gl.bindBuffer(gl.PIXEL_PACK_BUFFER, this.pbo); gl.getBufferSubData(gl.PIXEL_PACK_BUFFER, 0, dst); gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null); }
}
const dist2 = (p, e) => (p.x - e[0]) ** 2 + (p.y - e[1]) ** 2 + (p.z - e[2]) ** 2;
function invert(m) {
  const a = Array.from({ length: 4 }, (_, r) => [...[0, 1, 2, 3].map(c => m[c * 4 + r]), ...[0, 1, 2, 3].map(c => +(c === r))]);
  for (let c = 0; c < 4; c++) { let p = c; for (let r = c + 1; r < 4; r++) if (Math.abs(a[r][c]) > Math.abs(a[p][c])) p = r; [a[c], a[p]] = [a[p], a[c]]; const d = a[c][c]; a[c] = a[c].map(v => v / d); for (let r = 0; r < 4; r++) if (r !== c) { const f = a[r][c]; a[r] = a[r].map((v, k) => v - f * a[c][k]); } }
  const o = new Float32Array(16); for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) o[c * 4 + r] = a[r][4 + c]; return o;
}
