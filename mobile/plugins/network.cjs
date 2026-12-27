const fs = require('node:fs');
const path = require('node:path');
const { AndroidConfig, withAndroidManifest, withDangerousMod } = require('expo/config-plugins');

/**
 * Un serveur à la maison est souvent en HTTP simple, ou en HTTPS avec un certificat fait soi-même.
 * Android refuse les deux par défaut : on accepte le HTTP, et les certificats que l'utilisateur a installés sur son téléphone.
 */
const XML = `<?xml version="1.0" encoding="utf-8"?>
<network-security-config>
  <base-config cleartextTrafficPermitted="true">
    <trust-anchors><certificates src="system" /><certificates src="user" /></trust-anchors>
  </base-config>
</network-security-config>
`;
module.exports = (config) => withDangerousMod(withAndroidManifest(config, (c) => {
  AndroidConfig.Manifest.getMainApplicationOrThrow(c.modResults).$['android:networkSecurityConfig'] = '@xml/network';
  return c;
}), ['android', async (c) => {
  const d = path.join(c.modRequest.platformProjectRoot, 'app/src/main/res/xml');
  fs.mkdirSync(d, { recursive: true });
  fs.writeFileSync(path.join(d, 'network.xml'), XML);
  return c;
}]);
