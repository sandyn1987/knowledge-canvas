import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import electron from 'electron';

if (!existsSync('dist/index.html') || !existsSync('desktop-dist/desktop/bootstrap.cjs')) {
  console.error('先に npm.cmd run build を実行してください。');
  process.exitCode = 1;
} else {
  const env = { ...process.env };
  delete env.ELECTRON_RUN_AS_NODE;
  const child = spawn(electron, ['.'], { env, stdio: 'inherit' });
  child.on('error', error => {
    console.error(error.message);
    process.exitCode = 1;
  });
  child.on('exit', code => { process.exitCode = code ?? 1; });
}
