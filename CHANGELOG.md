# Changelog

Versions follow [semantic versioning](https://semver.org). The newest comes first.

## 1.3.2

- The source code is public, at https://github.com/pylocket/mcp-server, under the Apache
  License 2.0.
- `pylocket_protect` always looks at the file first, and uploads only one that PyLocket can
  protect. Before, it did not look when the call named the type, the platform and the Python
  version.
- On Windows, `pylocket_protect` refuses a file on another computer (a network path). Copy it
  to your computer first.
- Your API key is sent to PyLocket's address only: a redirect is not followed.
- With `--http`, many wrong API keys from one address no longer slow the server down for
  everybody else.

## 1.3.1

- The README and the tools say that the server is part of PyLocket's Pro plan. They still
  described how it behaves on the Free plan, which cannot use it.
- `pylocket_diagnose` says how to upgrade when the account is not on the Pro plan, instead of
  sending you to support.

## 1.3.0

New:

- `pylocket_diagnose` checks your account in one call: the connection, the key, your plan, the
  identity check, Stripe, your apps and their newest builds. It says what to do about each.
- `pylocket_explain_error` says what an error message means and how to put it right.
- `pylocket://docs` gives your AI tool PyLocket's guides to read, page by page.
- `PYLOCKET_DEBUG=1` writes what the server does, step by step, for you or for PyLocket's
  support. See the README's troubleshooting section.
- When your account still needs its identity check, the server says so when it starts, not
  only when a download is refused.
- `PYLOCKET_TELEMETRY=1` shares usage data: which tool ran, whether it worked and how long
  it took. It is off unless you turn it on, and `PYLOCKET_NO_TELEMETRY=1` keeps it off.

Changed:

- `pylocket_protect` uploads nothing when your project's `pylocket.toml` lists what to
  protect or what to leave out, and names the list. It cannot send these lists, and until
  now it left them out without telling you.
- `pylocket_reset_license_devices` says how many resets the license has left.
- When you stop `pylocket_protect`, it stops at once: a file that is on its way is not
  finished, and nothing is sent after it.
- The server no longer writes the progress of a protection to standard error. Your AI tool
  still gets it, and `PYLOCKET_DEBUG=1` shows it.
- `PYLOCKET_API_URL` must start with `https://`, except for this computer, because your
  API key is sent there.
- An API key with a space or a line break in it is refused when the server starts.
- When PyLocket's answer to a download request does not arrive, the server does not ask again
  on its own. Each link uses up one of the app's free downloads, on every plan, for as long
  as the app has any left.
- An upload may take as long as it needs. It ends when nothing has moved for 5 minutes; until
  now it ended after 5 minutes in all. While a large file is on its way, the server tells your
  AI tool how much of it is sent.
- When an upload stands still or breaks off, the message says so and what to do.
- An upload can be at most 5 GB. A file over 2 GB is too large to be sent from this server: it
  says so, and the PyLocket portal takes the file instead.

## 1.2.0

New:

- `pylocket_protect` needs only the file and a version. It reads the artifact type, the
  platform and the Python version from the file, says what it read, and asks for what
  the file does not say.
- `pylocket_protect` reports its progress to your AI tool while it works, and so does any
  call that has to wait for PyLocket.
- `--http` serves over HTTP, for several people or for a tool that cannot start a program.
  Every request brings its own API key. See the README.
- Every tool states whether it only reads, whether it ends something, and whether a
  repeat does more, so that your AI tool can decide what to ask you.
- `--version` and `--help`.

Changed:

- When your account still needs its identity check, the message says so and where to do it.
- An option the server does not know is an error, not ignored.

## 1.1.0

New tools:

- Licenses: `pylocket_get_license` shows one license, and `pylocket_reset_license_devices`
  frees its devices.
- Webhooks: `pylocket_set_webhook`, `pylocket_remove_webhook`, `pylocket_test_webhook`
  and `pylocket_get_webhook_status`.
- Updates for your users: `pylocket_push_app_update`, `pylocket_clear_app_push`,
  `pylocket_push_license_update` and `pylocket_clear_license_push`.
- Selling: `pylocket_create_payment_link`, `pylocket_regenerate_payment_link` and
  `pylocket_remove_payment_link`.
- `pylocket_get_pricing` shows PyLocket's current prices.

Changed:

- A tool that can add a license fee to your bill or cannot be undone now does nothing until
  it is called with `confirm` set to true. Without it, the answer says what would happen.
  To lengthen a free trial, which makes it a paid license, the call needs
  `convert_trial_to_paid` instead.
- License lists show the start of each key, not the whole key. `pylocket_get_license`
  shows the whole key when you ask for it. Apps no longer show their webhook addresses.
- `pylocket_list_licenses` filters by `license_type` (paid or trial) and finds a license
  by its key. The old `status` filter had no effect and is gone.
- `pylocket_protect` on the Free plan no longer uses up a free download by itself, and a
  refused download link no longer hides a finished build.
- `pylocket_create_license` refuses an end date that has passed or that it cannot read.
  `channel` is now a fixed list.
- `tar_gz` and `egg` are no longer offered as artifact types, because PyLocket does not
  protect them.

Fixed:

- When PyLocket says how long to wait, the server waits (up to a minute, twice) and tries
  again. After that the message says how long is left.
- A call you stopped is not sent again later.
- An id that is not one is refused before anything is sent, with what to do about it.
- A refusal that has nothing to do with your API key no longer tells you to check the key.

## 1.0.1

- App updates and license end dates work again.
- Reading one app or one build as a resource works.
- A license request whose answer was lost does not create and bill a second license.
- New README.

## 1.0.0

- First version.
