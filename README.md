# Baby Shark - Diaper Sales Tracker

Адаптивная SaaS-платформа для учета продаж подгузников, спроектированная специально для молодых мам (Mobile-First интерфейс, удобное управление со смартфона одной рукой).

---

## 📂 Структура проекта

```text
baby-shark-sales/
├── controllers/
│   └── mongoController.js  # Контроллер бизнес-логики, транзакций MongoDB и Soft Delete
├── models/
│   ├── Customer.js         # Mongoose-модель клиентов и долгов
│   ├── Product.js          # Mongoose-модель каталога товаров с флагом isDeleted
│   └── Sale.js             # Mongoose-модель продаж и расчета чистой прибыли
├── public/                 # Статические файлы фронтенда
│   ├── index.html          # Главная страница и UI
│   ├── styles.css          # Стили оформления (Tailwind + Custom)
│   ├── app.js              # Логика контроллера приложения
│   ├── catalog.js          # Базовый справочник ассортимента Baby Shark
│   ├── database.js         # Слой работы с БД (MongoDB / Local JSON / Supabase)
│   └── ai-assistant.js     # Логика ИИ-ассистента и чата
├── demo_monthly_db.json    # Сгенерированный месячный набор данных (30 дней)
├── ecosystem.config.js     # Конфигурация процесса PM2
├── logger.js               # Конфигурация логера Winston
├── mongodb_setup.js        # Скрипт инициализации схемы и генерации месячных данных
├── server.js               # Node.js / Express сервер и REST API
├── package.json            # Описание зависимостей проекта
├── supabase_setup.sql      # Резервный DDL-скрипт для Supabase
└── README.md               # Данная инструкция по деплою
```

---

## 🚀 Пошаговое руководство по деплою на чистый Ubuntu Server (VPS/VDS)

Данное руководство описывает процесс развертывания приложения на сервере под управлением **Ubuntu 20.04 / 22.04 LTS**.

### Шаг 1: Обновление системы и установка Node.js

Подключитесь к вашему серверу по SSH и обновите пакеты:
```bash
sudo apt update && sudo apt upgrade -y
```

Установите Node.js (рекомендуемая LTS версия 20.x) через официальный репозиторий NodeSource:
```bash
# Установка curl (если не установлен)
sudo apt install -y curl

# Загрузка и запуск скрипта установки NodeSource для Node.js 20.x
curl -fsSL https://deb.nodesource.com/setup_20.x | sudo -E bash -

# Установка Node.js и npm
sudo apt install -y nodejs

# Проверка версий
node -v
npm -v
```

---

### Шаг 2: Копирование проекта на сервер

Обычно проекты размещают в директории `/var/www/`. Создайте папку и перейдите в неё:
```bash
sudo mkdir -p /var/www/baby-shark-sales
sudo chown -R $USER:$USER /var/www/baby-shark-sales
cd /var/www/baby-shark-sales
```

Скопируйте файлы вашего проекта в созданную директорию с помощью `git clone` (если проект в репозитории) или используйте утилиту `scp` / SFTP (например, через FileZilla) с вашего локального компьютера:
```bash
# Пример копирования с локальной машины через SCP:
# scp -r /путь/к/локальному/проекту/* user@your_server_ip:/var/www/baby-shark-sales/
```

Установите зависимости проекта (Express.js и сжатие трафика compression):
```bash
npm install --production
```

---

### Шаг 3: Настройка фонового запуска с помощью PM2

**PM2** — это менеджер процессов для Node.js приложений, который автоматически перезапускает его в случае падения или перезагрузки сервера.

Установите PM2 глобально:
```bash
sudo npm install -g pm2
```

Запустите проект в PM2 из корневой директории приложения:
```bash
pm2 start server.js --name "baby-shark"
```

Настройте автозапуск PM2 при старте операционной системы:
```bash
# Сгенерировать команду настройки автозапуска
pm2 startup
```
*В консоли появится команда, которую нужно скопировать и запустить с правами `sudo` (например: `sudo env PATH=$PATH:/usr/bin pm2 startup systemd -u username --hp /home/username`).*

После запуска команды `pm2 startup`, сохраните текущий список процессов:
```bash
pm2 save
```

Полезные команды PM2:
- `pm2 status` — статус запущенных процессов.
- `pm2 logs` — просмотр логов в реальном времени.
- `pm2 restart baby-shark` — перезапуск приложения.

---

### Шаг 4: Настройка обратного прокси-сервера Nginx

Установите веб-сервер Nginx:
```bash
sudo apt install -y nginx
```

Создайте новый файл конфигурации для вашего сайта (замените `yourdomain.com` на ваш домен или используйте IP-адрес):
```bash
sudo nano /etc/nginx/sites-available/baby-shark
```

Вставьте следующую конфигурацию в файл (проксирует трафик с 80 порта на локальный порт 3000, где запущен Node.js):
```nginx
server {
    listen 80;
    server_name yourdomain.com www.yourdomain.com;

    # Максимальный размер загружаемых файлов
    client_max_body_size 10M;

    location / {
        proxy_pass http://localhost:3000;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection 'upgrade';
        proxy_set_header Host $host;
        proxy_cache_bypass $http_upgrade;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }

    # Логирование
    access_log /var/log/nginx/baby_shark_access.log;
    error_log /var/log/nginx/baby_shark_error.log;
}
```

Активируйте конфигурацию, создав символическую ссылку в каталог `sites-enabled`:
```bash
sudo ln -s /etc/nginx/sites-available/baby-shark /etc/nginx/sites-enabled/
```

Удалите дефолтную конфигурацию Nginx (чтобы избежать конфликтов):
```bash
sudo rm /etc/nginx/sites-enabled/default
```

Проверьте конфигурацию Nginx на наличие синтаксических ошибок:
```bash
sudo nginx -t
```

Если проверка успешна, перезапустите Nginx:
```bash
sudo systemctl restart nginx
```

---

### Шаг 5: Получение бесплатного SSL-сертификата Let's Encrypt (HTTPS)

Для защиты данных пользователей и авторизации обязательно использовать HTTPS. Установите Certbot и плагин для Nginx:
```bash
sudo apt install -y certbot python3-certbot-nginx
```

Запустите получение сертификата для вашего домена (замените `yourdomain.com` на реальный зарегистрированный домен, направленный на IP вашего сервера):
```bash
sudo certbot --nginx -d yourdomain.com -d www.yourdomain.com
```
*Certbot автоматически запросит сертификат у центра сертификации Let's Encrypt, настроит конфигурационные файлы Nginx для работы по HTTPS (порт 443) и сделает автоматическое перенаправление со старого HTTP (порт 80) на HTTPS.*

Сертификат выдается на 90 дней, но Certbot настраивает таймер `systemd` для автоматического продления сертификатов в фоне. Проверить автопродление можно командой:
```bash
sudo certbot renew --dry-run
```

---

## 🛠️ Переменные окружения и Настройки БД (Supabase)

1. Зарегистрируйтесь на [supabase.com](https://supabase.com/).
2. Создайте новый проект.
3. Откройте **SQL Editor** в консоли Supabase, вставьте содержимое файла `supabase_setup.sql` и выполните его. Скрипт создаст таблицы и RLS-политики.
4. Откройте вкладку **Админка** в интерфейсе "Baby Shark", введите ваши **Supabase Project URL** и **Anon Key** в форму интеграции и нажмите "Сохранить настройки".
5. Нажмите **"☁️ Выгрузить локальные данные в облако"**, чтобы синхронизировать ваши продажи с сервером.

---

## 🍃 Настройка основной СУБД MongoDB 7.0 и генерация тестовых данных

1. Установите MongoDB 7.0 на Ubuntu 22.04 LTS и инициализируйте Replica Set `rs0` (требуется для ACID-транзакций Mongoose):
```bash
mongosh --eval "rs.initiate()"
```
2. Скопируйте шаблон переменных окружения и задайте `MONGODB_URI`:
```bash
cp .env.example .env
```
3. Запустите генерацию демонстрационного месячного набора данных:
```bash
# Для MongoDB:
npm run seed:mongo

# Для локального JSON-режима (без запущенного демона MongoDB):
npm run seed:local
```
4. Запустите приложение через PM2:
```bash
pm2 start ecosystem.config.js --env production
pm2 save
```
