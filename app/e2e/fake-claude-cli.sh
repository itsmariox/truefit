#!/bin/sh
# A pretend `claude` program for the packaged TEST build only (CVAPP_CLAUDE_BINARY): it answers the free status check and the browser sign-in the way the real program does, using a
# marker file in the app's separate Claude settings folder. No browser, no network, no account.
marker="$CLAUDE_CONFIG_DIR/.e2e-signed-in"
if [ "$1 $2" = "auth status" ]; then
  if [ -f "$marker" ]; then echo '{"loggedIn":true,"authMethod":"claude.ai","subscriptionType":"pro","loginExpiresAt":"2099-01-01T00:00:00Z"}'; else echo '{"loggedIn":false,"authMethod":"none"}'; fi
  exit 0
fi
if [ "$1 $2" = "auth login" ]; then
  echo "Opening browser to sign in..."; echo "https://claude.ai/oauth/authorize?code=e2e "; sleep 1; : > "$marker"; echo "Login successful."; exit 0
fi
exit 1
