# Opening the app for the first time

Truefit is not signed by Apple yet, so macOS stops it the first time with a message like "Truefit cannot be opened because Apple cannot check it for malicious software". That is expected. To open it once:

1. Drag **Truefit** into your **Applications** folder.
2. Double-click it. When macOS warns you, click **Done** (do not move it to the Bin).
3. Open **System Settings → Privacy & Security**. Scroll down to the message about Truefit and click **Open Anyway**.
4. Enter your Mac password if asked, then click **Open** in the next box.

From then on it opens normally. If the app says it is damaged, open **Terminal** and run `xattr -dr com.apple.quarantine /Applications/Truefit.app`, then try again.

Only do this for a copy you got from the person or place you trust.

When you first connect, choose Claude or ChatGPT and press **Connect**. Your browser opens so you can approve using your own plan. There are no API keys: Truefit only works with a Claude plan or a ChatGPT plan. "Continue with ChatGPT" is the button for a ChatGPT plan.

## Updating

When a new version is out, Truefit shows **Update available** at the top of the window. Download the new disk image, drag **Truefit** into **Applications** and choose **Replace**. macOS will ask you to approve it again (**Open Anyway**, as above), because each build is unsigned. Your profile, jobs and settings stay. macOS may ask permission to use Truefit's saved sign-in; if you refuse, you may need to connect again.
