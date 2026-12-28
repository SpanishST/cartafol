[Documentation](README.md) · [Français](../fr/android.md)

# Android app

1. On the phone, download the APK from the [latest release](https://github.com/SpanishST/cartafol/releases/latest) and open it. You can also [build it](development.md#building-the-apk). Android asks you to allow installation from this source.
2. In Cartafol, on the “Phones” page, check the server address, then show the code.
3. Scan the code with the app. It works once, for ten minutes.

Without the code, type the server address and the password in the app.

The app scans one page or a whole pile, sends, searches, shows and corrects. Without a network, pages stay on the phone and leave when the server answers again. With the app open, sending resumes at once. With the app closed, Android picks the moment: at best one attempt every fifteen minutes, sometimes far fewer depending on the brand. Documents you have already opened stay readable offline.

The scanner relies on Google Play services. On the first scan, Google downloads its module, which needs Internet access. Without these services, the app takes a plain photo.

A linked phone sees every document but cannot change the server settings. If it is lost, remove it on the “Phones” page: the app erases its copies as soon as it reaches the server.
