# Upwave Shield backup and rollback

Apply the migration only after taking a database backup. The commands below create a portable backup and do not expose credentials in the repository.

```bash
supabase db dump --linked -f upwave-backup-$(date +%Y%m%d-%H%M%S).sql
supabase db push --linked
```

The Shield migration is additive. It creates the `upwave_shield` schema, event journal, restrictions, settings, guards and owner-only metrics functions. It does not delete messages or storage objects. To roll back, first disable enforcement in the owner panel, then restore the backup to a separate project and switch the project connection only after checking it.

The repository intentionally contains no database URL, service-role key, VAPID private key or backup file. Keep generated backups outside the repository.
