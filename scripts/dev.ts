import { spawn } from 'node:child_process';
import { createServer } from 'vite';
import electronPath from 'electron';

async function start() {
  const buildProc = spawn(process.execPath, ['scripts/build-electron.mjs'], {
    stdio: 'inherit',
  });
  await new Promise<void>((resolve, reject) => {
    buildProc.on('exit', (code) =>
      code === 0 ? resolve() : reject(new Error(`Electron build failed with code ${code}`)),
    );
  });

  const server = await createServer();
  await server.listen();
  const address = server.httpServer?.address();
  const port = typeof address === 'object' && address ? address.port : 5173;
  const devUrl = `http://127.0.0.1:${port}`;
  console.log(`[dev] Vite dev server running at ${devUrl}`);

  const env: NodeJS.ProcessEnv = { ...process.env, VITE_DEV_SERVER_URL: devUrl };
  delete env.ELECTRON_RUN_AS_NODE;

  const electronProc = spawn(String(electronPath), ['.'], {
    stdio: 'inherit',
    env,
  });

  const shutdown = async () => {
    await server.close();
    process.exit(0);
  };

  electronProc.on('close', () => {
    void shutdown();
  });

  process.on('SIGINT', () => {
    electronProc.kill('SIGINT');
    void shutdown();
  });
}

start().catch((err) => {
  console.error(err);
  process.exit(1);
});
