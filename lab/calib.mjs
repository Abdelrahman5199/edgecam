// Prints the race camera calibration for nvrd: node lab/calib.mjs > lab/calib.txt
import { calibration } from './web/sim.js';
console.log(calibration().map(r => r.join(',')).join(';'));
