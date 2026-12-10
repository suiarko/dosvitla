import { spawn } from 'node:child_process';
import electronPath from 'electron';

const env: NodeJS.ProcessEnv = { ...process.env };
delete env.ELECTRON_RUN_AS_NODE;

const child = spawn(String(electronPath), ['.'], {
  stdio: 'inherit',
  env,
});

child.on('exit', (code) => {
  process.exit(code ?? 0);
});
