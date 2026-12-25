// iOS can take the window's scene from an app that's been in the background a while, and hand it a new one when it's opened again. Expo then starts
// React Native a second time over the one that's still running, which can crash (github.com/expo/expo/issues/55145, open in SDK 58). This moves the
// window that's there to the new scene instead. Take it out when Expo does that itself.
const fs = require('fs');
const path = require('path');
const { withDangerousMod } = require('expo/config-plugins');

const SWIFT = `internal import Expo
import UIKit

// Made by plugins/scene.js
@objc(SceneDelegate)
class SceneDelegate: ExpoAppSceneDelegate {
  override func scene(_ scene: UIScene, willConnectTo session: UISceneSession, options connectionOptions: UIScene.ConnectionOptions) {
    guard let place = scene as? UIWindowScene, let running = (UIApplication.shared.delegate as? AppDelegate)?.window, running.rootViewController != nil else {
      super.scene(scene, willConnectTo: session, options: connectionOptions)
      return
    }
    running.windowScene = place
    window = running
    running.makeKeyAndVisible()
    // a link that opened it again
    if !connectionOptions.urlContexts.isEmpty { self.scene(scene, openURLContexts: connectionOptions.urlContexts) }
    connectionOptions.userActivities.forEach { self.scene(scene, continue: $0) }
  }
}
`;

module.exports = config => withDangerousMod(config, ['ios', c => {
  const file = path.join(c.modRequest.platformProjectRoot, c.modRequest.projectName, 'SceneDelegate.swift');
  const was = fs.readFileSync(file, 'utf8');
  if (!was.includes('Made by plugins/scene.js')) {
    // only over the empty one Expo makes: if that's changed, somebody should look at this again
    if (!/class SceneDelegate: ExpoAppSceneDelegate \{\s*(\/\/[^\n]*\s*)*\}\s*$/.test(was)) throw new Error('plugins/scene.js: Expo’s SceneDelegate.swift isn’t empty any more');
    fs.writeFileSync(file, SWIFT);
  }
  return c;
}]);
