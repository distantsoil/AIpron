# Calendar sync

Planned meals can appear in your calendar at dinner time (set the time under **Settings → Calendar**).

**Apple Calendar, or anything that subscribes to a link**

1. Settings → Calendar → **Copy link**.
2. In Apple Calendar: *File → New Calendar Subscription*, paste, and set refresh to every hour.

Your calendar app needs to reach AIpron's address, so subscribe from a device on the same network or VPN. **New link** stops the old link from working.

**Google Calendar (push)**

Google can't subscribe to a link on a home network, so AIpron pushes events instead. This takes a one-time Google Cloud setup:

1. Create a service account in Google Cloud and download its JSON key.
2. Save it as `data/gcal-key.json`.
3. Share your Google calendar with the service account's email, with *Make changes to events*.
4. In Settings → Calendar, paste the calendar ID and turn on **Push meals automatically**.
