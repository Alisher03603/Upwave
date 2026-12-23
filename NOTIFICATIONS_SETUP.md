# Upwave — настройка системных уведомлений

В проект добавлен Web Push. Для его работы нужны HTTPS, разрешение пользователя на уведомления, SQL-миграция и Edge Function.

## 1. Создать VAPID-ключи один раз

В терминале на компьютере с Node.js:

```bash
npx --yes web-push generate-vapid-keys --json
```
