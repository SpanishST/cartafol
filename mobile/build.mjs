/**
 * Builds the signed APK: node build.mjs [--emulator]
 * Needs JAVA_HOME (JDK 17) and ANDROID_HOME. The android/ project is generated again from app.json, do not edit it.
 */
import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const here = import.meta.dirname, emulator = process.argv.includes('--emulator'), win = process.platform === 'win32';
const { JAVA_HOME, ANDROID_HOME } = process.env;
if (!JAVA_HOME || !ANDROID_HOME) { console.error('JAVA_HOME and ANDROID_HOME must be set.'); process.exit(1); }
const launch = (cmd, args, o = {}) => { const r = spawnSync(cmd, args, { stdio: 'inherit', cwd: here, ...o }); if (r.status !== 0) { console.error(r.error ?? `Failed: ${path.basename(cmd)}`); process.exit(1); } };

// Android only accepts an update signed with the same key: back it up, it cannot be made again.
const vault = path.join(here, 'signing-key'), keystore = path.join(vault, 'cartafol.p12'), secret = path.join(vault, 'password.txt');
if (existsSync(keystore) !== existsSync(secret)) { console.error(`One of the two files of ${vault} is missing. Restore your backup.`); process.exit(1); }
if (!existsSync(keystore)) {
  mkdirSync(vault, { recursive: true });
  const password = randomBytes(24).toString('hex');
  launch(path.join(JAVA_HOME, 'bin', win ? 'keytool.exe' : 'keytool'), ['-genkeypair', '-storetype', 'PKCS12', '-keystore', keystore, '-alias', 'cartafol', '-keyalg', 'RSA', '-keysize', '4096', '-validity', '20000', '-dname', 'CN=Cartafol', '-storepass:env', 'CARTAFOL_PASSWORD'], { env: { ...process.env, CARTAFOL_PASSWORD: password } });
  writeFileSync(secret, password, { mode: 0o600 });
  console.log(`Signing key created in ${vault}. Back up this folder.`);
}
const password = readFileSync(secret, 'utf8').trim();

launch(process.execPath, [path.join(here, 'node_modules/expo/bin/cli'), 'prebuild', '--platform', 'android', '--no-install'], { env: { ...process.env, CI: '1' } });
const android = path.join(here, 'android'), g = (n) => `ORG_GRADLE_PROJECT_android.injected.signing.${n}`;
const env = { ...process.env, NODE_ENV: 'production', [g('store.file')]: keystore, [g('store.password')]: password, [g('key.alias')]: 'cartafol', [g('key.password')]: password };
// Without reactNativeDevServerIp, React Native writes the local address of this computer in the APK.
launch(win ? 'cmd.exe' : './gradlew', [...(win ? ['/c', '.\\gradlew.bat'] : []), 'assembleRelease', '--build-cache', '-PreactNativeDevServerIp=127.0.0.1', `-PreactNativeArchitectures=arm64-v8a${emulator ? ',x86_64' : ''}`, '-Dorg.gradle.jvmargs=-Xmx4g -XX:MaxMetaspaceSize=1g', '--console=plain', '--no-daemon'], { cwd: android, env });
const { version } = JSON.parse(readFileSync(path.join(here, 'app.json'), 'utf8')).expo, output = path.join(here, `cartafol-${version}${emulator ? '-emulator' : ''}.apk`);
copyFileSync(path.join(android, 'app/build/outputs/apk/release/app-release.apk'), output);
console.log(`APK ready: ${output}`);
