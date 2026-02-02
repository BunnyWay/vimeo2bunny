# Vimeo to Bunny.net Stream Migration CLI

A command-line tool to migrate videos from Vimeo to Bunny.net Stream, preserving folder structure and metadata without downloading video files locally.

## Features

- **Direct URL Transfer**: Uses Bunny's URL fetch feature - videos transfer directly from Vimeo to Bunny without downloading locally
- **Folder Preservation**: Vimeo folders are converted to Bunny collections
- **Metadata Mapping**: Preserves title, description, and tags
- **Resumable Migrations**: Can resume interrupted migrations
- **Dry Run Mode**: Preview migration plan before executing
- **Progress Tracking**: Real-time progress display with status indicators

## Requirements

- Node.js 18+
- Vimeo Pro/Premium/Business account (required for download links)
- Bunny.net account with a Stream library

## Installation

### Quick Install (Recommended)

**macOS/Linux:**
```bash
curl -fsSL https://raw.githubusercontent.com/BunnyWay/vimeo2bunny/main/scripts/install.sh | bash
```

**Windows (PowerShell):**
```powershell
irm https://raw.githubusercontent.com/BunnyWay/vimeo2bunny/main/scripts/install.ps1 | iex
```

### Manual Download

Download the appropriate binary from [Releases](https://github.com/BunnyWay/vimeo2bunny/releases):
- macOS (Intel): `vimeo2bunny-macos-x64`
- macOS (Apple Silicon): `vimeo2bunny-macos-arm64`
- Linux: `vimeo2bunny-linux-x64`
- Windows: `vimeo2bunny-win-x64.exe`

### From Source

```bash
# Clone or download this project
cd vimeo2bunny-cli

# Install dependencies
npm install

# Build the project
npm run build

# Link globally (optional)
npm link
```

## Configuration

### Getting Vimeo Credentials

1. Go to [Vimeo Developer Portal](https://developer.vimeo.com/apps)
2. Create a new app or use an existing one
3. Generate an access token with scopes: `public`, `private`, `video_files`

### Getting Bunny Stream Credentials

1. Log in to [Bunny.net Panel](https://panel.bunny.net)
2. Navigate to your Stream library
3. Go to **API** section
4. Copy the **Library ID** and **Library API Key**

Note: This tool uses only the library-specific API key, not the account-level API key.

### Configure the CLI

```bash
vimeo2bunny config
```

You'll be prompted to enter:
- Vimeo access token
- Bunny Stream Library API key
- Bunny Stream Library ID

Alternatively, you can use environment variables in a `.env` file:

```env
VIMEO_ACCESS_TOKEN=your_token
BUNNY_LIBRARY_ID=your_library_id
BUNNY_LIBRARY_API_KEY=your_library_api_key
```

## Usage

### List Vimeo Content

Preview your Vimeo videos and folders:

```bash
# List everything
vimeo2bunny list

# List only folders
vimeo2bunny list --folders

# List only videos
vimeo2bunny list --videos
```

### Run Migration

```bash
# Preview migration (no changes made)
vimeo2bunny migrate --dry-run

# Run migration
vimeo2bunny migrate

# Migrate specific folder only
vimeo2bunny migrate --folder <vimeo-folder-id>

# Adjust concurrency (default: 3)
vimeo2bunny migrate --concurrency 5

# Resume interrupted migration
vimeo2bunny migrate --resume
```

### Check Status

```bash
vimeo2bunny status
```

## How It Works

1. **Discovery**: Fetches all videos and folders from your Vimeo account
2. **Collection Creation**: Creates Bunny collections matching your Vimeo folder structure
3. **URL Fetch**: For each video:
   - Gets a fresh download URL from Vimeo (URLs expire after 24h)
   - Sends the URL to Bunny's fetch endpoint
   - Bunny downloads the video directly from Vimeo
4. **Metadata Transfer**: Sets title, description, and tags on the Bunny video
5. **Progress Tracking**: Saves state to allow resuming if interrupted

## Metadata Mapping

| Vimeo Field | Bunny Field | Notes |
|-------------|-------------|-------|
| `name` | `title` | Direct mapping |
| `description` | `metaTags[description]` | Stored as meta tag |
| `tags` | `metaTags[keywords]` | Comma-separated |
| Folder | Collection | Folder→Collection mapping |

## Progress Indicators

```
├─ My Folder (3 videos)
│  ├─ ✓ Video 1.mp4
│  ├─ ⟳ Video 2.mp4 (processing 45%)
│  └─ ○ Video 3.mp4 (pending)
```

- `✓` - Completed
- `⟳` - Processing (with percentage)
- `○` - Pending
- `✗` - Failed

## Troubleshooting

### "No download link available"

Your Vimeo account needs Pro/Premium/Business tier to access download links.

### "URL expired"

Download URLs expire after 24 hours. The tool fetches fresh URLs for each video, but if a migration is paused for too long, you may need to restart.

### "Rate limited"

Both Vimeo and Bunny have rate limits. The tool handles this automatically with exponential backoff.

## License

MIT
