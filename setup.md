# Try RecruitFlow with your own applications

You can [try the fictional demo](https://recruitflow.replit.app/) without a key. For real recommendations, run a private copy of this repository. Each copy uses one owner’s Apollo account.

## 1. Check your Apollo access first

In Apollo, go to **Settings → Integrations → [API Keys](https://developer.apollo.io/)** and [create a scoped key](https://docs.apollo.io/docs/create-api-key) for **`api/v1/mixed_people/api_search`**. Leave the master key option off.

If that endpoint is locked, you may need a paid subscription. [Apollo’s People Search docs](https://docs.apollo.io/reference/people-api-search) say free accounts need a work email and may have additional eligibility requirements. Check your account before upgrading.

## 2. Connect your private Replit copy

Import the repo into your own Replit workspace. Use Node.js 24, run `pnpm install --frozen-lockfile` and connect Clerk for sign-in. In **Tools → Secrets**, check these app settings.

| Name | Value |
| --- | --- |
| `CLERK_PUBLISHABLE_KEY` and `CLERK_SECRET_KEY` | The matching keys from your Clerk application. Reuse them if Replit already configured Clerk. |
| `EXPO_PUBLIC_RECRUITFLOW_PRIVATE_ENABLED` | `true` to show the private sign-in screen |
| `RECRUITFLOW_APOLLO_USER_ID` | Your Clerk user ID from **Users** in the Clerk dashboard |
| `APOLLO_API_KEY` | Your scoped Apollo key |

If you need a Clerk user ID, start the **Project** workflow with the first two rows set, open **Private** and sign up. Then add the last two settings and restart **Project**. Keep the Apollo key and Clerk secret on the server. Never give them an `EXPO_PUBLIC_` prefix or commit them to GitHub.

## 3. Find people

Open **Private** and sign in as the owner. Enter up to five active applications, including the company name as it appears in Apollo, its domain (like `example.com`), the role and the date you applied. Add the team and product if you know them. Edit the search titles and tap **Recommend people**.

Each tap makes one search for the selected domains and titles. RecruitFlow ranks the first 100 results and shows up to ten current matches. Names may be partly hidden. The app keeps the applications and results on this screen only. It doesn’t import your application history, look up emails, create drafts for real people or send messages.

**If the form is missing**, check the owner ID, key and private flag, then restart. **If Apollo denies access**, check the endpoint permission and plan. **If the list is empty**, check the exact employer name and try broader titles. To disable search, remove the Apollo key, turn off the private flag and restart.
