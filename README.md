# vimeo2bunny

Migrate videos from Vimeo to [Bunny.net Stream](https://bunny.net/stream/). Videos transfer directly from Vimeo to Bunny via URL fetch — nothing is downloaded to your machine.

## Quick Start

```bash
# Run directly (no install needed)
npx vimeo2bunny config
npx vimeo2bunny migrate
```

## Installation

### npx (recommended — zero install)

Just prefix any command with `npx`:

```bash
npx vimeo2bunny <command>
```

### npm global install

```bash
npm install -g vimeo2bunny
vimeo2bunny <command>
```

### From source

```bash
git clone https://github.com/BunnyWay/vimeo2bunny.git
cd vimeo2bunny
npm install
npm run build
npm link  # makes `vimeo2bunny` available globally
```

## Setup

You need API credentials from both Vimeo and Bunny.net.

### 1. Get your Vimeo access token

1. Go to the [Vimeo Developer Portal](https://developer.vimeo.com/apps)
2. Create or select an app
3. Generate an access token with scopes: `public`, `private`, `video_files`

> **Note:** A Vimeo Standard or Advanced plan is required for download links.

### 2. Get your Bunny Stream credentials

1. Log in to [Bunny.net](https://panel.bunny.net)
2. Open your Stream library → **API** section
3. Copy the **Library ID** and **Library API Key**

> This uses the library-specific API key, not the account-level key.

### 3. Configure the CLI

```bash
vimeo2bunny config
```

You'll be prompted for your Vimeo token, Bunny Library ID, and Bunny API key.

Alternatively, set environment variables (or use a `.env` file):

```bash
export VIMEO_ACCESS_TOKEN=your_token
export BUNNY_LIBRARY_ID=your_library_id
export BUNNY_LIBRARY_API_KEY=your_api_key
```

## Usage

### List your Vimeo content

```bash
vimeo2bunny list             # everything
vimeo2bunny list --folders   # folders only
vimeo2bunny list --videos    # videos only
```

### Migrate videos

```bash
# Preview what will happen (no changes made)
vimeo2bunny migrate --dry-run

# Run the migration
vimeo2bunny migrate

# Migrate a specific folder
vimeo2bunny migrate --folder <vimeo-folder-id>

# Adjust parallel transfers (default: 3, max: 20)
vimeo2bunny migrate --concurrency 5

# Resume an interrupted migration
vimeo2bunny migrate --resume
```

### Check migration status

```bash
vimeo2bunny status
```

## How It Works

1. **Discover** — Fetches all videos and folders from your Vimeo account
2. **Map folders** — Creates Bunny collections matching your Vimeo folder structure
3. **Transfer** — For each video, gets a download URL from Vimeo and sends it to Bunny's fetch endpoint. Bunny downloads directly from Vimeo.
4. **Metadata** — Copies title, description, and tags to the Bunny video
5. **Track** — Saves progress to `~/.vimeo2bunny/migration-state.json` so migrations can be resumed

### What gets migrated

| Vimeo | Bunny | Notes |
|-------|-------|-------|
| `name` | `title` | Direct mapping |
| `description` | `metaTags[description]` | Stored as meta tag |
| `tags` | `metaTags[keywords]` | Comma-separated |
| Folder | Collection | Folder → Collection |

## Troubleshooting

**"No download link available"** — Your Vimeo plan must be Standard or Advanced to access download links.

**"URL expired"** — Vimeo download URLs expire after 24 hours. The tool fetches fresh URLs, but very long pauses may require restarting.

**"Rate limited"** — Handled automatically with exponential backoff. No action needed.

## License

MIT — see [LICENSE](LICENSE)
