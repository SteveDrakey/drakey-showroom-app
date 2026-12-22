// Build number from the release workflow, and the Android upload key when it's there (never in this repo).
const { withAppBuildGradle } = require('expo/config-plugins');

module.exports = config => {
  const build = process.env.BUILD_NUMBER || '1';
  config.ios = { ...config.ios, buildNumber: build };
  config.android = { ...config.android, versionCode: Number(build) };
  return withAppBuildGradle(config, c => {
    let g = c.modResults.contents;
    if (g.includes('ANDROID_KEYSTORE')) return c;
    const put = (find, add) => {
      if (!find.test(g)) throw new Error(`plugins/release.js: ${find} isn't in app/build.gradle any more`);
      g = g.replace(find, m => m + add);
    };
    put(/signingConfigs \{\n/, `        release {
            if (System.getenv("ANDROID_KEYSTORE")) {
                storeFile file(System.getenv("ANDROID_KEYSTORE"))
                storePassword System.getenv("ANDROID_KEYSTORE_PASSWORD")
                keyAlias "upload"
                keyPassword System.getenv("ANDROID_KEYSTORE_PASSWORD")
            }
        }
`);
    const before = g;
    g = g.replace(/(buildTypes \{[\s\S]*?release \{[\s\S]*?)signingConfig signingConfigs\.debug/,
      '$1signingConfig System.getenv("ANDROID_KEYSTORE") ? signingConfigs.release : signingConfigs.debug');
    if (g === before) throw new Error('plugins/release.js: no release signingConfig to change');
    c.modResults.contents = g;
    return c;
  });
};
