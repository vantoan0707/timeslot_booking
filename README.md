# Hẹn đi chơi

Web app đặt lịch hẹn cho 2 người: người tạo đề xuất khung giờ trên lịch tuần, người được mời chọn hoặc đề xuất lại.
Web tĩnh (React) host trên Vercel, dữ liệu ở Supabase.

- `/` link mời · `/admin` trang quản trị · `/admin/new` tạo buổi hẹn mới

## 1. Supabase
1. Tạo project tại supabase.com.
2. SQL Editor → dán toàn bộ `supabase/schema.sql` → Run. Đặt mật khẩu quản trị: `update app_config set value = '<mật khẩu>' where key = 'admin_key';`
3. Project Settings → API: lấy **Project URL** và **anon / publishable key**. Không dùng `service_role` / secret key.

## 2. Chạy trên máy
Chép `client/.env.example` thành `client/.env.local`, điền 2 giá trị, rồi:
```
npm install
npm run dev     # http://localhost:5173/admin
npm test        # kiểm tra các quy tắc trong schema.sql (không cần Supabase)
```

## 3. Vercel
1. Đẩy code lên GitHub (repo private được).
2. Vercel → Add New → Project → chọn repo (để Root Directory là gốc repo).
3. Environment Variables: `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` → Deploy.
4. Mở `https://<tên>.vercel.app/admin`, nhập mật khẩu quản trị, tạo buổi hẹn.
5. Gửi `https://<tên>.vercel.app/` cho người được mời.

Gói Supabase miễn phí tạm dừng project nếu khoảng 1 tuần không dùng (bấm Restore để chạy lại).

`server/` và `_backup_express/` là bản Express + SQLite cũ, không còn dùng.
