/**
 * Fabrique l'APK signé : node build.mjs [--emulator]
 * Demande JAVA_HOME (JDK 17) et ANDROID_HOME. Le projet android/ est régénéré à partir de app.json, ne pas l'éditer.
 */
import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const ici = import.meta.dirname, emulateur = process.argv.includes('--emulator'), win = process.platform === 'win32';
const { JAVA_HOME, ANDROID_HOME } = process.env;
if (!JAVA_HOME || !ANDROID_HOME) { console.error('JAVA_HOME et ANDROID_HOME doivent être définis.'); process.exit(1); }
const lancer = (cmd, args, o = {}) => { const r = spawnSync(cmd, args, { stdio: 'inherit', cwd: ici, ...o }); if (r.status !== 0) { console.error(r.error ?? `Échec : ${path.basename(cmd)}`); process.exit(1); } };

// Android n'accepte une mise à jour que signée par la même clé : à sauvegarder, elle ne se refait pas.
const coffre = path.join(ici, 'signing-key'), magasin = path.join(coffre, 'cartafol.p12'), secret = path.join(coffre, 'password.txt');
if (existsSync(magasin) !== existsSync(secret)) { console.error(`Il manque un des deux fichiers de ${coffre}. Remettez votre sauvegarde.`); process.exit(1); }
if (!existsSync(magasin)) {
  mkdirSync(coffre, { recursive: true });
  const mdp = randomBytes(24).toString('hex');
  lancer(path.join(JAVA_HOME, 'bin', win ? 'keytool.exe' : 'keytool'), ['-genkeypair', '-storetype', 'PKCS12', '-keystore', magasin, '-alias', 'cartafol', '-keyalg', 'RSA', '-keysize', '4096', '-validity', '20000', '-dname', 'CN=Cartafol', '-storepass:env', 'CARTAFOL_PASSWORD'], { env: { ...process.env, CARTAFOL_PASSWORD: mdp } });
  writeFileSync(secret, mdp, { mode: 0o600 });
  console.log(`Clé de signature créée dans ${coffre}. Sauvegardez ce dossier.`);
}
const mdp = readFileSync(secret, 'utf8').trim();

lancer(process.execPath, [path.join(ici, 'node_modules/expo/bin/cli'), 'prebuild', '--platform', 'android', '--no-install'], { env: { ...process.env, CI: '1' } });
const android = path.join(ici, 'android'), g = (n) => `ORG_GRADLE_PROJECT_android.injected.signing.${n}`;
const env = { ...process.env, NODE_ENV: 'production', [g('store.file')]: magasin, [g('store.password')]: mdp, [g('key.alias')]: 'cartafol', [g('key.password')]: mdp };
lancer(win ? 'cmd.exe' : './gradlew', [...(win ? ['/c', '.\\gradlew.bat'] : []), 'assembleRelease', '--build-cache', `-PreactNativeArchitectures=arm64-v8a${emulateur ? ',x86_64' : ''}`, '-Dorg.gradle.jvmargs=-Xmx4g -XX:MaxMetaspaceSize=1g', '--console=plain', '--no-daemon'], { cwd: android, env });
const { version } = JSON.parse(readFileSync(path.join(ici, 'app.json'), 'utf8')).expo, sortie = path.join(ici, `cartafol-${version}${emulateur ? '-emulator' : ''}.apk`);
copyFileSync(path.join(android, 'app/build/outputs/apk/release/app-release.apk'), sortie);
console.log(`APK prêt : ${sortie}`);
