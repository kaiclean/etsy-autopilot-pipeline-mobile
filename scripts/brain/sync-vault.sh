#!/usr/bin/env bash
# Copy the private OmniGram Obsidian vault into data/omnibrain/ for local use only.
# data/omnibrain/ is git-ignored: this repository is public, so the vault is never committed.
# Hosted deployments read new notes from the brain_vault_notes table (see docs/BRAIN_DAILY.md).
# Usage: scripts/brain/sync-vault.sh
# Env: VAULT_SRC (default /workspace/omnigram/OmniBrain), MEDIA_DIR (for thumbnails)
set -euo pipefail
SRC="${VAULT_SRC:-/workspace/omnigram/OmniBrain}"
REPO="$(cd "$(dirname "$0")/../.." && pwd)"
DEST="data/omnibrain/vault"
[ -d "$SRC" ] || { echo "vault source not found: $SRC" >&2; exit 1; }
cd "$REPO"
git check-ignore -q "$DEST" || { echo "$DEST is not git-ignored; refusing to copy private data" >&2; exit 1; }
rm -rf "$DEST.tmp" && mkdir -p "$DEST.tmp"
# Leave out raw Archive/ files, media and Obsidian workspace state.
(cd "$SRC" && tar cf - --exclude=./Archive --exclude=Archive --exclude='*.mp4' --exclude='*.mov' --exclude='*.webm' \
  --exclude='*.jpg' --exclude='*.png' --exclude='*.zip' --exclude=.obsidian --exclude=.trash --exclude=.DS_Store .) | (cd "$DEST.tmp" && tar xf -)
rm -rf "$DEST" && mv "$DEST.tmp" "$DEST"
python3 "$REPO/scripts/brain/make-thumbs.py" || echo "thumbnail step failed (continuing)"
n=$(find "$DEST" -name '*.md' | wc -l | tr -d ' ')
echo "copied $n notes into $DEST (local only, not committed)"
