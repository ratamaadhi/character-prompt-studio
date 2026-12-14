import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const run = promisify(execFile);

async function nativePrompt() {
  const script = `
    try
      set answer to display dialog "Izinkan tindakan uji Prompt Studio pada Item Contoh?" ¬
        with title "Konfirmasi uji Prompt Studio" buttons {"Tolak", "Izinkan"} ¬
        default button "Tolak" cancel button "Tolak" giving up after 10
      if gave up of answer then return "expired"
      if button returned of answer is "Izinkan" then return "approved"
      return "declined"
    on error number -128
      return "declined"
    end try`;
  const { stdout } = await run('/usr/bin/osascript', ['-e', script], { timeout: 12_000 });
  return stdout.trim();
}

export async function confirmExample(prompt = nativePrompt) {
  try {
    const decision = await prompt();
    if (['approved', 'declined', 'expired'].includes(decision)) return decision;
  } catch {
    // A missing or unavailable desktop session never implies approval.
  }
  return 'unavailable';
}
