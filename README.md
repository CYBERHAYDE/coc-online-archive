# COC Igbogbo app

## Update everything at once (version 2026.11.30.5)

This update adds: music notes in hymns, member zones, absence reasons, a Share tab, clearer Deactivate and Reactivate for accounts, and passcode resets for anyone, separate Call and WhatsApp buttons for members with more than one phone number, a much fuller Reports screen, and an Officiators tab.
Do the steps in order and do not stop in the middle. The website and the backend must be updated together.

### Step 1. Backend (Google Sheet)
1. Open your church Google Sheet, then Extensions, then Apps Script.
2. Click inside the code, press Ctrl+A, then Delete.
3. Open `backend/Code.gs` from this folder, copy everything, paste it in, and click Save.
4. Choose `setup` in the function list at the top and click Run. If Google asks for permission again, allow it. This adds the new Zone, Status and Reason columns for you.
5. Click Deploy, then Manage deployments, then the pencil icon. Under Version choose New version, then click Deploy.

### Step 2. Website (GitHub)
6. Open your GitHub repository for the app.
7. Click Add file, then Upload files. Drag in everything from this folder except `backend`, `test` and `README.md`. Include the whole `js` folder so the old files are replaced.
8. Click Commit changes. Wait about 2 minutes.

### Step 3. Check it worked
9. Open the app on your phone, close it fully, and open it again. Open Your account. The last line should say Version 2026.11.30.5. If it shows an older version, close the app once more and reopen it.

### Step 4. Add the music notes to your hymns
10. Open Hymns, then Upload PowerPoints, and pick your hymn files again.
11. Songs that are already in the book show a warning. Tick the box that says Replace songs that already have the same number, so they are updated with their notes instead of being added twice.
12. Leave Include the music notes ticked and tap Save. Pictures take longer, so allow about a minute for every 10 songs and keep the screen on. If it stops halfway, run it again with Replace ticked.
13. When it finishes, tap Save all the music on this phone on the Hymns screen. Do the same on any phone that should show the notes without signal.

### Step 5. Give members a zone
14. Open Members, tap a member, tap Edit, fill in Zone (for example Zone 1), and Save. You can group the list by zone, filter by zone, and take attendance one zone at a time.

## What is new

- Officiators tab: shows who is handling each duty at each service or event, such as presiding, song leader, opening prayer, scripture reading, Lord's Supper, offering, sermon and closing prayer. Everyone can read it. The next service also shows on the Home screen, and a member sees You next to their own duty, with a note at the top when they are serving. Admins tap New service or event, pick the date and name, and fill in the names on one screen: start typing and pick a member, or type any name such as a visiting preacher. Rows can be added, removed and moved up or down, and one Save stores the whole service. A new service can start from the standard list of duties, or copy the last one with the same name, with the names cleared or kept. The Standard duties button changes that list. Share sends the line-up to WhatsApp or any app as plain text. Past services stay under Earlier services for 90 days.
- Reports and analysis: open Reports and pick Day, Week, Month, Year or Custom dates. Use the arrows to step to the earlier or later period, and the service filter to look at one service. Every figure is compared with the period just before it. You get: services held, total and average attendance, turnout as a share of active members, different people who came, absences, new visitors and new members; a Highlights list in plain words; a chart you can switch between attendance, absences, new visitors, new members and prospects; attendance by service and the reasons given for absence; a table that breaks turnout down by zone, department, gender, age group or marital status (tap a heading to sort); a Who is attending list that sorts members into regular, sometimes, rarely and not seen (tap one to see the names and call them); visitors and prospects with who brought or contacted them; and the membership today. This period downloads the attendance for the chosen dates, with names, zones and reasons. Everything downloads all the sheets. Weeks run Sunday to Saturday.
- Several phone numbers: type them in the Phone field separated by a comma or a slash, for example `0803 123 4567, 0905 111 2222`. The member page shows Call and WhatsApp buttons for each number, and the Missed lately list labels them by the last four digits. Numbers saved earlier with a space, a slash or the word or between them are split correctly too.
- Passcode resets for anyone: open Accounts, tap a name, and choose Reset passcode (Set a temporary passcode for admins). The app suggests an easy to read temporary passcode. Give it to the person yourself. It logs them out everywhere, and the moment they log in they are made to choose their own passcode before they can use anything. The owner can reset anyone except the owner account. Admins can reset members only, not other admins. If you forget your own passcode, use Change my passcode in your account menu, or `emergencyResetPasscode` in Apps Script if you cannot log in.
- Hymns with notes: music pictures from the PowerPoint slides show above or below the words, one verse at a time. Dark mode inverts the notes so they are easy to read in a dim hall.
- Zone on every member, with a zone filter and a group by zone view, in Attendance and in Reports.
- Absence reasons: when taking attendance, tap Absent? next to a name, pick a reason or type your own. Reasons show in Missed lately, in Past services and in Reports. Absent members are never counted as present.
- Share tab: copy the app link, or send it by WhatsApp, Telegram, Facebook, text message or email, with a message you can change.
- Deactivate: Accounts, tap a name, Deactivate this account. They are logged out everywhere and cannot log in until you reactivate them. Nothing they did is deleted. Deactivated accounts have a red tag and a filter.

## First time setup

If you are setting up from nothing, do Step 1 and Step 2 above, then:
1. Open the website, tap Create account, and sign up with your name and a passcode.
2. In Apps Script, type that exact name in `OWNER_NAME` at the top of `Code.gs` and Save.
3. Choose `makeOwner` and click Run. Log out and back in. You now see Accounts.

If you forget your passcode, fill in the two values inside `emergencyResetPasscode` in Apps Script, run it, log in, then clear them again.

## Good to know

- Member records, photos, zones and absence reasons are visible to admins only.
- Music pictures are kept private in your Drive folder. Members can only load a picture through a song it belongs to.
- Only .pptx files can be read, not older .ppt files. Pictures saved as EMF or WMF cannot be shown; the app tells you when that happens.
- Every online open of the app loads the newest files. Change the VERSION line in `js/core.js` each time you upload, so you can see which version a phone has.
- `test/` holds automated checks and is not needed to run the app.
