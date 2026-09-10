# Login Lockout Database Fix

Fixed the production database setup failure that occurred when an older `users` table already existed without the new login-lockout columns.

The schema now adds these columns with `ALTER TABLE ... ADD COLUMN IF NOT EXISTS` **before** creating the login-lockout index:

- `failed_login_attempts`
- `login_lock_level`
- `login_locked_until`
- `login_blocked`

This is required because PostgreSQL `CREATE TABLE IF NOT EXISTS` does not modify an existing table.

The PostgreSQL SSL message shown by Render is only a Node `pg` compatibility warning; it is not the cause of the failed build. The actual failure was the missing `login_blocked` column.
