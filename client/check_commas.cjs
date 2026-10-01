const fs = require('fs');
const content = fs.readFileSync('src/audio/timeline.ts', 'utf8');
const lines = content.split('\n');
for (let i = 54; i < 125; i++) {
  const line = lines[i];
  const trimmed = line.trim();
  if (trimmed && !trimmed.startsWith('//') && !trimmed.startsWith('/*') && 
      trimmed.includes(':') && !trimmed.endsWith(',') && !trimmed.endsWith('}') && 
      !trimmed.endsWith('{') && !trimmed.endsWith(')') && !trimmed.endsWith(']') &&
      trimmed.includes(':') && !trimmed.includes('=>') && !trimmed.includes('interface') &&
      !trimmed.includes('type') && !trimmed.includes('const') && !trimmed.includes('function') &&
      !trimmed.includes('export') && !trimmed.includes('import')) {
    console.log('Line', i+1, ': ', lines[i].trim());
  }
}