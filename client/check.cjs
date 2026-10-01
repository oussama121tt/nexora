const fs = require('fs');
const c1 = fs.readFileSync('src/main.ts', 'utf8');
const c2 = 'console.log("VRM Avatar Chat initialized");';
console.log('Equal:', c1.includes(c2.trim()));
console.log('Main ends with:', JSON.stringify(fs.readFileSync('src/main.ts', 'utf8').slice(-100)));