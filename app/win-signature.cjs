const { execFile } = require('node:child_process');
const { win32 } = require('node:path');

const signatureCommand = Buffer.from(`
$ErrorActionPreference = 'Stop'
$signature = Get-AuthenticodeSignature -LiteralPath $env:ILUMIN8_VERIFY_INSTALLER
$certificate = $signature.SignerCertificate
if ($null -eq $certificate) { throw 'No signing certificate' }
@{
  status = $signature.Status.ToString()
  subject = $certificate.Subject
  name = $certificate.GetNameInfo([System.Security.Cryptography.X509Certificates.X509NameType]::SimpleName, $false)
} | ConvertTo-Json -Compress
`, 'utf16le').toString('base64');

function verifyWindowsInstaller(publishers, installer, { run = execFile, root = process.env.SystemRoot } = {}) {
  return new Promise(resolve => {
    if (!Array.isArray(publishers) || !publishers.length || publishers.some(name => typeof name !== 'string' || !name.trim()) ||
        typeof root !== 'string' || !win32.isAbsolute(root) || typeof installer !== 'string' || !win32.isAbsolute(installer)) {
      resolve('Invalid Windows signature verification configuration.');
      return;
    }
    const powershell = win32.join(root, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
    run(powershell, ['-NoLogo', '-NoProfile', '-NonInteractive', '-EncodedCommand', signatureCommand], {
      windowsHide: true, timeout: 30000, maxBuffer: 16384, env: { ...process.env, ILUMIN8_VERIFY_INSTALLER: installer }
    }, (error, result) => {
      if (error) { resolve('Windows could not verify the update signature.'); return; }
      try {
        const { status, subject, name } = JSON.parse(result.replace(/^\uFEFF/, ''));
        resolve(status === 'Valid' && publishers.some(publisher => publisher === subject || publisher === name) ? null :
          'The update signature does not match the trusted publisher.');
      } catch { resolve('Windows returned an unreadable signature verification result.'); }
    });
  });
}

module.exports = { verifyWindowsInstaller };
