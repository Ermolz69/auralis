import { spawn } from 'node:child_process';

let started = false;
let done = false;
let worker;
function finish(code) {
  if (done) return;
  done = true;
  process.exitCode = code;
  if (process.connected) process.disconnect();
}

process.once('message', (message) => {
  if (
    started ||
    typeof message?.command !== 'string' ||
    !Array.isArray(message.args) ||
    message.args.some((item) => typeof item !== 'string')
  ) {
    finish(2);
    return;
  }
  started = true;
  worker = spawn(message.command, message.args, { stdio: 'inherit', windowsHide: true });
  worker.once('error', () => finish(1));
  worker.once('exit', (code, signal) => finish(signal ? 1 : (code ?? 1)));
});

process.once('disconnect', () => {
  if (!done) worker?.kill();
  finish(1);
});
