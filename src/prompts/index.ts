export const prompts = {
  "protect-my-app": {
    name: "protect-my-app",
    description: "Step-by-step guide to protect a Python application with PyLocket",
    arguments: [
      {
        name: "file_path",
        description: "Path to the artifact to protect (e.g., ./dist/myapp.exe)",
        required: false,
      },
    ],
    handler: (args?: { file_path?: string }) => ({
      messages: [
        {
          role: "user" as const,
          content: {
            type: "text" as const,
            text: `I want to protect a Python application with PyLocket.${
              args?.file_path ? ` The artifact is at: ${args.file_path}` : ""
            }

Please help me through these steps:
1. First, use pylocket_list_apps to see my existing apps, or pylocket_create_app to create one
2. Then use pylocket_protect to upload and protect the artifact. The file path and a version are enough for most files: PyLocket reads the artifact type, platform and Python version from the file, and asks if the file does not say
3. PyLocket builds the protected version, which usually takes a few minutes
4. Once complete, I'll get a download URL for the protected artifact

Supported files: a Windows, Linux or macOS program made with PyInstaller, a zip of an app's folder (PyInstaller, cx_Freeze, Briefcase), a zipped macOS .app, a wheel, and .py, .pyw and .pyz files
Not supported: tar archives and eggs. For a tar archive, zip the same files and protect the zip, or build a wheel. For an egg, build a wheel (a zip of its files is handled like the egg).
Supported Python versions: 3.12, 3.13, 3.14, 3.15`,
          },
        },
      ],
    }),
  },

  "setup-licensing": {
    name: "setup-licensing",
    description: "Guide to setting up license keys and device limits for your app",
    arguments: [
      {
        name: "app_id",
        description: "Application UUID to create licenses for",
        required: false,
      },
    ],
    handler: (args?: { app_id?: string }) => ({
      messages: [
        {
          role: "user" as const,
          content: {
            type: "text" as const,
            text: `I want to set up licensing for my PyLocket-protected app.${
              args?.app_id ? ` App ID: ${args.app_id}` : ""
            }

Please help me:
1. Use pylocket_list_apps to find the app (or I'll provide the app_id)
2. Use pylocket_create_license to create license keys with appropriate settings:
   - device_limit: how many devices can activate this license (default: 3)
   - expires_at: optional expiration date (YYYY-MM-DD)
   - license_type: "standard" for paid customers, "demo" for trial users
   - email: customer email for tracking
   A license can add a fee to my bill, so tell me what it costs (pylocket_get_pricing) and ask me before you create it
3. I can use pylocket_list_licenses to see all licenses
4. I can revoke or extend licenses, or free a license's devices, as needed`,
          },
        },
      ],
    }),
  },

  "distribute-app": {
    name: "distribute-app",
    description: "Guide to distributing your protected app to end-users",
    arguments: [
      {
        name: "app_id",
        description: "Application UUID to distribute",
        required: false,
      },
    ],
    handler: (args?: { app_id?: string }) => ({
      messages: [
        {
          role: "user" as const,
          content: {
            type: "text" as const,
            text: `I want to distribute my PyLocket-protected app to end-users.${
              args?.app_id ? ` App ID: ${args.app_id}` : ""
            }

Options:
1. **Direct Link** — Use pylocket_create_direct_link to generate a one-time download link. The end-user sees a branded page, enters their name and email, and downloads the app. A license key is automatically created, which can add a fee to my bill, so ask me first.

2. **Stripe Payment Link** — If I've connected Stripe and set a Stripe Price ID on the app (via pylocket_update_app with stripe_price_id), use pylocket_create_payment_link. Anyone with the link can buy the app through Stripe checkout. After payment, they receive the download automatically.

3. **Update for existing users** — Use pylocket_push_app_update to offer a new build to everyone who has the app. Tell me how many devices it reaches and ask me first.

Which distribution method would you like to set up?`,
          },
        },
      ],
    }),
  },
};
