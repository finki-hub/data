#!/usr/bin/env bash
# Nightly backup of the FINKI Hub Directus instance: a custom-format pg_dump of
# the database and a tarball of the uploads volume. Kept locally (7 days) and
# uploaded to the private R2 bucket in backup.env (daily/, plus weekly/ on
# Sundays; the bucket's lifecycle rules expire old copies).
# The files Directus stores in R2 are copied into files/ of the same
# bucket, which no lifecycle rule expires.
set -euo pipefail

cd /root/directus
set -a
. ./backup.env
. ./storage.env
set +a

dir=/root/directus/backups
stamp=$(date -u +%Y%m%dT%H%M%SZ)
mkdir -p "$dir"

# After a reboot the catch-up run can start before Postgres is ready.
for _ in $(seq 60); do
  docker compose exec -T db pg_isready -U directus -d directus -q 2>/dev/null && break
  sleep 5
done
umask 077

dump="$dir/directus-$stamp.dump"
uploads="$dir/uploads-$stamp.tar.zst"

docker compose exec -T db pg_dump -U directus -d directus -Fc -Z 6 > "$dump.part"
mv "$dump.part" "$dump"
# Fail if the dump is not a readable archive.
docker compose exec -T db pg_restore --list < "$dump" > /dev/null

docker run --rm -v directus_uploads:/uploads:ro alpine:3.22 tar -C /uploads -cf - . \
  | zstd -q -19 > "$uploads.part"
mv "$uploads.part" "$uploads"

export RCLONE_CONFIG=/dev/null
export RCLONE_CONFIG_R2_TYPE=s3
export RCLONE_CONFIG_R2_PROVIDER=Cloudflare
export RCLONE_CONFIG_R2_ACCESS_KEY_ID="$R2_ACCESS_KEY_ID"
export RCLONE_CONFIG_R2_SECRET_ACCESS_KEY="$R2_SECRET_ACCESS_KEY"
export RCLONE_CONFIG_R2_ENDPOINT="$R2_ENDPOINT"
export RCLONE_CONFIG_R2_NO_CHECK_BUCKET=true
# R2 answers the HEAD with a versionId that rclone 1.60 sends after each
# upload with 501 Not Implemented, failing the first attempt of every copy.
export RCLONE_CONFIG_R2_NO_HEAD=true

prefixes=(daily)
[ "$(date -u +%u)" = 7 ] && prefixes+=(weekly)
for prefix in "${prefixes[@]}"; do
  rclone copyto --s3-no-check-bucket "$dump" "r2:$R2_BUCKET/$prefix/$(basename "$dump")"
  rclone copyto --s3-no-check-bucket "$uploads" "r2:$R2_BUCKET/$prefix/$(basename "$uploads")"
done

# The files Directus stores in R2 (the session schedules), copied into
# files/ of the backup bucket. Only new and changed files are copied, and a
# file deleted in Directus stays in the backup.
export RCLONE_CONFIG_FILES_TYPE=s3
export RCLONE_CONFIG_FILES_PROVIDER=Cloudflare
export RCLONE_CONFIG_FILES_ACCESS_KEY_ID="$STORAGE_R2_KEY"
export RCLONE_CONFIG_FILES_SECRET_ACCESS_KEY="$STORAGE_R2_SECRET"
export RCLONE_CONFIG_FILES_ENDPOINT="$STORAGE_R2_ENDPOINT"
rclone copy --s3-no-check-bucket "files:$STORAGE_R2_BUCKET/directus" "r2:$R2_BUCKET/files"
files=$(rclone lsf -R --files-only "r2:$R2_BUCKET/files" | wc -l)

find "$dir" -type f -mtime +6 -delete
echo "backup $stamp: $(du -h "$dump" | cut -f1) database, $(du -h "$uploads" | cut -f1) uploads -> ${prefixes[*]}, $files stored files in files/"
