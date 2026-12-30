# Play Evolution on local Wi-Fi

Build the game first with `npm install` and `npm run build`. Double-click **START EVOLUTION WIFI.bat** on the computer. Connect the phone or tablet and computer to the same Wi-Fi network. Scan the QR code on the computer, or enter the displayed address into the device browser.

The server works without an internet connection once the build and Node.js are installed. Leave the server window open. Close it when finished. Every device on the same network can access the game while it runs. Some guest and public networks prevent devices from connecting to each other. The firewall may ask whether to allow local connections. No firewall settings are changed by this launcher.

Progress is stored in each device's browser. It is separate from progress at the GitHub Pages address. An iPhone may require a second tap for sound and its silent switch can affect audio.

The QR generator is the vendored qrcode-terminal 0.12.0 QRCode implementation. The package license is in vendor/LICENSE and the QRCode source retains its original MIT notice.
