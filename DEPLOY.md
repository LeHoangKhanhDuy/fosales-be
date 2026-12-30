# Triển khai FoSales

## Triển khai hai domain trên host hiện tại

Frontend [fosales.fotech.solutions](https://fosales.fotech.solutions) gọi trực tiếp [fosales-api.fotech.solutions](https://fosales-api.fotech.solutions). Phần này áp dụng khi API đã đặt sau reverse proxy riêng. Không chạy thêm Caddy trên cổng 80/443 đang do Nginx sử dụng.

**API** — đặt các giá trị sau trong môi trường của tiến trình NestJS trên VPS, giữ nguyên DATABASE_URL, JWT_SECRET và các biến thời hạn phiên. Khởi động lại tiến trình sau khi sửa. Nếu dùng PM2 với biến môi trường shell, dùng restart với --update-env. Không sao chép .env development lên máy chủ.

```dotenv
NODE_ENV=production
CORS_ORIGINS=https://fosales.fotech.solutions
OPEN_SWAGGER=false
```

Có thể bỏ `COOKIE_DOMAIN` hoặc đặt `COOKIE_DOMAIN=` để cookie chỉ thuộc host API. Xóa cả giá trị cũ trong cấu hình tiến trình nếu có, rồi khởi động lại BE. FE dùng giá trị CSRF mà API trả khi đăng nhập hoặc refresh. Chỉ đặt TRUST_PROXY=1 khi thực sự có đúng một proxy tin cậy và cổng API không mở trực tiếp. Chuyển nguyên OPTIONS và các header đến NestJS. Không thêm CORS lần thứ hai ở Nginx. Cho phép tải ảnh với client_max_body_size 8m và tắt proxy_buffering cho /api/products/events.

**FE** — chạy npm ci và npm run build trong FoSale-Management. Giải nén nội dung dist vào thư mục web root của fosales.fotech.solutions sao cho index.html nằm ngay tại root và tài khoản Nginx đọc được file. Trong server HTTPS **của FE**, cấu hình cho React Router như dưới đây, thay location / hiện có nếu cần.

```nginx
index index.html;
location / {
    try_files $uri $uri/ /index.html;
}
```

Kiểm tra bằng nginx -t trước khi reload. Nếu dùng Vercel, dùng vercel.json có sẵn và cấu hình domain FE ở trên thay cho Nginx. Truy cập qua tên miền chính thức để cookie SameSite hoạt động.

```bash
curl -I https://fosales.fotech.solutions/login
curl -i https://fosales-api.fotech.solutions/api/health
curl -i -X OPTIONS https://fosales-api.fotech.solutions/api/auth/login -H 'Origin: https://fosales.fotech.solutions' -H 'Access-Control-Request-Method: POST' -H 'Access-Control-Request-Headers: content-type,x-csrf-token,idempotency-key,if-match'
```

Mong đợi FE 200, health 200, OPTIONS 204 với Access-Control-Allow-Origin đúng domain FE và Access-Control-Allow-Credentials true. Đăng nhập, tải lại, thử lưu dữ liệu và kiểm tra ảnh. Nếu trước đây đã dùng cookie cấp domain cha, xoá cookie FoSales cũ và đăng nhập lại.

## Phương án khác — Docker Compose cùng origin trên VPS riêng

Dùng máy Linux có Docker Engine và Compose v2 hỗ trợ `up --wait`. Hướng dẫn giả định Ubuntu, Bash, quyền chạy Docker, hai repository cùng cấp và một tên miền. Thay `app.example.com` bằng tên miền của bạn trong mọi ví dụ.

Caddy phục vụ React và chuyển nguyên đường dẫn `/api/*` đến NestJS. API kết nối PostgreSQL 17 qua mạng Docker riêng. Chỉ gateway công bố cổng 80 và 443. Cùng origin giúp trình duyệt gửi cookie, đọc CSRF, tải ảnh có xác thực và theo dõi SSE. Chạy một API vì sự kiện sản phẩm đang truyền trong tiến trình.

## 1. Chuẩn bị

- Trỏ bản ghi A về IP VPS. Chỉ tạo AAAA nếu VPS có IPv6 hoạt động. Để DNS trỏ trực tiếp đến VPS, không đặt thêm proxy phía trước khi dùng `TRUST_PROXY=1`.
- Cho phép TCP 80, 443 và giữ đường SSH quản trị. Không mở 3000, 5432. Kiểm tra không có web server khác chiếm 80/443.
- Cài [Docker Engine và Compose plugin trên Ubuntu](https://docs.docker.com/engine/install/ubuntu/). Dùng tài khoản triển khai tin cậy. Quyền Docker tương đương quyền quản trị máy.
- Đưa hai repo lên máy bằng Git hoặc chép mã nguồn. Không chép node_modules, file .env local, thư mục dist hoặc khóa SSH vào repo. Cả hai repo phải chứa các file production mới.

```bash
sudo apt-get update
sudo apt-get install -y git curl openssl ca-certificates cron
docker version
docker compose version
sudo mkdir -p /opt/fosales
sudo chown "$USER":"$(id -gn)" /opt/fosales
cd /opt/fosales
# Thay hai URL bằng URL Git thực của bạn
git clone <URL_GIT_BACKEND> FoSale-BE
git clone <URL_GIT_FRONTEND> FoSale-Management
cd FoSale-BE
test -f ../FoSale-Management/Dockerfile.production
```

Các lệnh dưới đây chạy từ `/opt/fosales/FoSale-BE`. Dùng `sh deploy/compose.sh` để chọn đúng file production. Không dùng `docker compose up` trần vì file mặc định dành cho local. Không đặt biến shell DOMAIN, DB_PASSWORD, DB_ROOT_PASSWORD, JWT_SECRET, COMPOSE_PROJECT_NAME khác với môi trường dự định.

## 2. Cấu hình một lần

```bash
sh deploy/configure.sh app.example.com
sh deploy/compose.sh config --quiet
```

Script tạo `.env.production` với quyền 600 và từ chối ghi đè. Lưu riêng bản sao an toàn trong kho bí mật. Không gửi nội dung hoặc kết quả `compose config` không có `--quiet` vào log hay chat.

| Biến | Ý nghĩa |
| --- | --- |
| DOMAIN | Host duy nhất, không chứa https, cổng hoặc đường dẫn |
| DB_ROOT_PASSWORD | Mật khẩu riêng của postgres dùng khởi tạo DB |
| DB_PASSWORD | Mật khẩu hex cho role fosales sở hữu DB, không có quyền superuser |
| JWT_SECRET | Bí mật ký token của môi trường này |
| FE_DIR | Tuỳ chọn, mặc định ../FoSale-Management |

Không tạo lại mật khẩu khi cập nhật. PostgreSQL chỉ chạy init-db.sh khi volume mới. Đổi mật khẩu trong file không tự đổi mật khẩu role đang tồn tại. FE build với VITE_API_BASE_URL trống. Cookie chỉ áp dụng cho host hiện tại. Không cần thiết lập Vercel cho phương án này.

## 3. Triển khai mới

Nếu chuyển dữ liệu có sẵn, đọc mục 7 trước khi chạy lệnh này.

```bash
sh deploy/release.sh
sh deploy/compose.sh ps
curl -fsS https://app.example.com/api/health
curl -fsS https://app.example.com/login | head
```

Release build hai image, chờ DB, chạy Prisma migrate deploy, kiểm tra các bảng và cột công ty rồi khởi động API và gateway. Không chạy seed. Caddy tự xin và gia hạn TLS, lưu chứng chỉ ở volume tls. Có thể phải chờ cấp chứng chỉ lần đầu. Health phải trả status ok và database up. Compose chờ API nhưng không xác nhận DNS hoặc chứng chỉ công khai.

### Tạo Super Admin lần đầu

Chỉ thực hiện trên DB mới. Trong Bash, nhập mật khẩu riêng từ trình quản lý mật khẩu, 16–128 ký tự. Không dùng tài khoản mẫu của README local. Lệnh không đưa mật khẩu vào history hay biến môi trường container.

```bash
read -rs -p 'Mật khẩu Super Admin: ' admin_password
echo
printf '%s' "$admin_password" | sh deploy/compose.sh exec -T api node dist/cli/create-super-admin.js
unset admin_password
```

Đăng nhập tại `https://app.example.com/login` với username `superadmin`. Nếu tài khoản đã có, script dừng và giữ nguyên mật khẩu. Tạo gói dịch vụ, công ty, admin công ty rồi dùng admin tạo cửa hàng và nhân viên.

### Kiểm tra sau triển khai

1. Tải lại trực tiếp /super-admin và /sales/pos. Kiểm tra đăng nhập, refresh phiên, đăng xuất.
2. Tạo dữ liệu kiểm thử riêng. Tải ảnh sản phẩm và logo, kiểm tra ảnh sau khi tải lại. Truy cập ảnh khi chưa đăng nhập phải bị từ chối.
3. Mở hai phiên cùng công ty. Đổi giá ở một phiên, kiểm tra POS phiên kia và kết nối /api/products/events trong Network. Kiểm tra công ty khác không thấy dữ liệu.
4. Dùng đơn thử để lưu nháp nhận hàng, thanh toán rồi trả hàng. Không dùng đơn thật để thử. Kiểm tra nhân viên bị chặn khi vào trang quản trị.

## 4. Vận hành

```bash
sh deploy/compose.sh logs --tail=100 api gateway db
sh deploy/compose.sh exec -T api npx prisma migrate status
sh deploy/compose.sh exec -T db psql -U fosales -d fosales -c 'SELECT count(*) FROM pg_stat_activity'
df -h
docker system df
```

Dữ liệu ở các volume database và uploads của project fosales-prod. Ảnh không được phục vụ trực tiếp bằng file server. Không chạy down -v, volume prune hoặc prisma migrate reset trên production. Theo dõi dung lượng, số kết nối PostgreSQL, lỗi 5xx và thiết lập xoay log Docker trên VPS. Mỗi công ty hoạt động có pool Prisma riêng.

## 5. Sao lưu

```bash
sh deploy/backup.sh
```

Mỗi thư mục backups/YYYYMMDDTHHMMSSZ chứa db.dump (toàn DB gồm public và các tenant), uploads.tar.gz và SHA256SUMS. Chỉ dùng thư mục có đủ ba file và checksum hợp lệ. Script không tự xoá bản cũ. Sao lưu khi đang chạy lấy DB và ảnh lần lượt. Để có mốc đồng nhất, dừng API trong khung bảo trì, sao lưu rồi khởi động lại.

```bash
sh deploy/compose.sh stop api
sh deploy/backup.sh
sh deploy/compose.sh up -d --wait
```

Để chạy hằng ngày lúc 02:15 theo giờ VPS, mở `crontab -e` với tài khoản có quyền Docker và thêm một dòng sau. Kiểm tra đường dẫn Docker qua `command -v docker`, bật cron và xác nhận log sau lần chạy đầu.

```cron
15 2 * * * cd /opt/fosales/FoSale-BE && /usr/bin/flock -n /opt/fosales/FoSale-BE/.backup.lock sh deploy/backup.sh >> backups.log 2>&1
```

Tránh trùng giờ release. Đồng bộ bản sao đã mã hoá ra nơi khác ngoài VPS, giới hạn người đọc, đặt thời hạn lưu và thử restore định kỳ. Chỉ có backup trên cùng ổ đĩa sẽ không cứu được khi mất VPS.

## 6. Cập nhật và quay lại phiên bản trước

Ghi lại commit của cả hai repo. Sao lưu trước khi đổi phiên bản. Chọn đúng nhánh hoặc tag đã kiểm thử ở cả hai repo.

```bash
git rev-parse HEAD
git -C ../FoSale-Management rev-parse HEAD
sh deploy/backup.sh
git pull --ff-only
git -C ../FoSale-Management pull --ff-only
sh deploy/release.sh
curl -fsS https://app.example.com/api/health
```

Release có khoảng gián đoạn khi dừng API đang chạy để sao lưu và migrate. Nếu lỗi, lệnh dừng, API có thể đang tắt. Kiểm tra logs và migrate status, sửa nguyên nhân trước khi chạy lại. Không dùng db push. Không tự đánh dấu migration thành công.

Prisma migrate deploy áp dụng các migration đã viết. Khi sửa bảng nghiệp vụ, migration phải xử lý cả schema công ty đã tồn tại. deploy/check-tenants.sql dừng khi thiếu bảng/cột so với mẫu public. Nó không tự sửa dữ liệu, không đối chiếu kiểu, enum, index, view hoặc ràng buộc. Thử trên bản phục hồi trước khi nâng cấp thật.

Nếu cấu trúc DB tương thích ngược, checkout hai commit cũ và build lại. Nếu không tương thích, giữ nguyên hệ thống cũ để điều tra, phục hồi bản backup trước nâng cấp trên VPS trống với đúng phiên bản code, kiểm tra rồi chuyển DNS. Dữ liệu sau thời điểm backup cần đối soát riêng.

## 7. Khôi phục hoặc chuyển từ local

Dùng VPS mới hoặc project cô lập có volume trống. Không trỏ hai hệ thống đang ghi vào cùng dữ liệu. Lấy cả hai repo ở phiên bản phù hợp, tạo .env.production mới như mục 2 và chép thư mục backup vào backups/. Không chạy release trước restore.

```bash
sh deploy/compose.sh build
sh deploy/restore.sh backups/20261223T020000Z
sh deploy/release.sh
```

Thay tên thư mục bằng mốc thật. Script kiểm checksum, yêu cầu API tắt, không có bảng nghiệp vụ và volume uploads trống. Restore dùng role fosales và không mang theo quyền của role nguồn. Nếu lỗi giữa chừng, kiểm tra đích trước khi thử lại. Không ghi đè dữ liệu đang hoạt động.

Nếu lấy từ local, dừng ghi trước, dùng pg_dump 17 tạo file custom format từ đúng DB và nén **nội dung** thư mục uploads, giữ nguyên thư mục con theo công ty. Ví dụ Bash dưới đây dành cho local dùng Docker Compose mặc định của BE và lưu ảnh local. Không dùng PowerShell cũ chuyển hướng dữ liệu nhị phân.

```bash
mkdir -p backups/import
docker compose exec -T postgres pg_dump -U fosales -d fosales -Fc --no-acl > backups/import/db.dump
tar -C uploads -czf backups/import/uploads.tar.gz .
(cd backups/import && sha256sum db.dump uploads.tar.gz > SHA256SUMS)
```

Chuyển thư mục import qua kênh bảo mật. Kiểm tra lịch sử _prisma_migrations và tài khoản trước khi công khai. Nếu DB local tạo bằng db push, cần đối chiếu và baseline migration trên bản sao trước. Đổi mật khẩu test và thu hồi các phiên cũ trước khi cho người dùng truy cập. Ưu tiên DB trống khi không cần dữ liệu cũ.

## 8. Xử lý lỗi

| Triệu chứng | Kiểm tra |
| --- | --- |
| HTTPS không lên | DNS A/AAAA, cổng 80/443, log gateway, xung đột Nginx |
| 502 | Trạng thái api, logs api và db, kết quả migration |
| 403 khi đăng nhập hoặc ghi | Dùng đúng HTTPS và DOMAIN, kiểm tra Origin, cookie, CSRF, không tắt guard |
| Ảnh 404 | Đúng volume uploads, thư mục công ty, cookie và URL /api/uploads/files |
| POS không cập nhật | Kiểm tra SSE và proxy trung gian, chỉ chạy một API |
| Không kết nối DB | Kiểm tra volume đã khởi tạo, role và mật khẩu cũ, không tạo lại .env tùy tiện |

## 9. Chạy local như cũ

BE dùng docker-compose.yml mặc định, .env local và npm run start:dev. FE dùng npm run dev và proxy Vite đến localhost:3000. File Vercel hiện có được giữ nguyên. Cấu hình production trong hướng dẫn này dành cho FE và BE cùng VPS.

## Giao hàng nội bộ

1. Tạo khóa ứng dụng ở [Geoapify](https://myprojects.geoapify.com/). Đặt `GEOAPIFY_API_KEY` trong `.env.local` của BE khi chạy dev hoặc file môi trường của Compose trên VPS. Không đặt khóa trong Vite. Khởi động lại API sau khi thay khóa.
2. Trước khi chạy bản mới, sao lưu PostgreSQL và áp dụng migration `20261230000000_internal_delivery` bằng quy trình migrate deploy bên trên. Migration bổ sung phí giao vào đơn bán và tạo bảng cho public cùng các schema công ty cũ. Với Compose, chạy `sh deploy/compose.sh run --rm api npm run prisma:deploy` bằng image mới rồi cập nhật dịch vụ API và FE.
3. Cập nhật địa chỉ chi tiết của cửa hàng. Vào Bán hàng → Giao hàng nội bộ → Cài đặt phí giao, lưu giá theo km và số km miễn phí. Tại Đội ngũ tài xế thêm tài xế hoạt động. Admin và quản lý cấu hình trong phạm vi cửa hàng của phiên hiện tại. Thu ngân tạo và xử lý đơn.
4. Tại Tạo đơn giao, nhập địa chỉ Việt Nam. Máy chủ gửi hai địa chỉ tới Geoapify để tìm tọa độ, lấy tuyến xe máy và bản đồ tĩnh. Một báo giá có thể dùng bốn lượt gọi dịch vụ ngoài. Chỉ bật khi đã kiểm tra hạn mức và chính sách xử lý dữ liệu. Đối chiếu hai địa chỉ trả về trên bản đồ trước khi giao. Liên kết Chỉ đường mở Google Maps, tuyến có thể khác. Không có khóa hoặc không thể tính tuyến thì chỉ lưu nháp.
5. Trừ quãng đường miễn phí, lấy số km tròn còn lại nhân với đơn giá. Ví dụ đi 2,345 km với giá 5.000đ/km thì phí là 10.000đ nếu không miễn phí km đầu hoặc 5.000đ nếu miễn phí 1 km đầu. Báo giá có hiệu lực 15 phút. Đổi địa chỉ hoặc bảng giá cần tính lại. Chọn sản phẩm, tài xế, tiền mặt hoặc chuyển khoản. Lưu nháp chưa tạo hóa đơn. Tạo đơn trừ kho và ghi hóa đơn chờ thanh toán gồm cả phí giao.
6. Mở Đơn giao hàng, chọn đơn rồi Bắt đầu giao. Với COD, chọn Đã giao và thu tiền khi nhận đủ. Với chuyển khoản, chọn Hoàn tất giao hàng sau khi SePay xác nhận. Hủy trước khi hoàn tất chỉ sau khi hàng đã về cửa hàng để hoàn kho. Thu ngân chịu giới hạn hủy của POS. Đơn hoàn tất dùng luồng trả hàng, trả toàn bộ hoàn cả phí giao theo tổng hóa đơn.

### Thanh toán VietQR

BE đọc VIETQR_BANKS_URL (HTTPS), VIETQR_CACHE_TTL (giây, mặc định 86400) và VIETQR_TIMEOUT (mili giây, mặc định 10000). Khi dùng Compose, đặt các giá trị ghi đè trong .env.production và tạo lại container api. Triển khai BE trước FE.

GET /api/payments/banks dùng bộ nhớ từng tiến trình, gộp các yêu cầu đồng thời. Khi VietQR lỗi, BE trả danh sách gần nhất và thử lại sau tối đa 60 giây khi có yêu cầu mới. Nếu chưa có dữ liệu, BE trả 503.

### Nhận tiền tự động qua SePay Free

1. Dừng tạo đơn QR trong lúc nâng cấp. Đối soát các đơn QR cũ trước khi chuyển phiên bản. Chỉ đơn mới có mã FS. Hệ thống không tự ghép giao dịch cũ theo mã hóa đơn hoặc số tiền.
2. Chạy `npm run prisma:deploy` trên DB đích bằng quy trình migration ở trên. Cần cả `20261231000000_store_payment` và `20270101000000_sepay`. Build lại BE và FE. Không chạy seed production.
3. Trong **Cửa hàng và nhân viên**, mở cấu hình thanh toán của cửa hàng. Sao chép ID cửa hàng (UUID), chọn ngân hàng và lưu tài khoản nhận. Danh sách lấy từ VietQR và lọc theo [gói Free của SePay](https://sepay.vn/bang-gia.html). Kiểm tra điều kiện liên kết tài khoản, hạn mức và phí vượt gói trước khi thử.
4. Liên kết đúng tài khoản trên SePay. Tại [Cấu hình mã thanh toán](https://developer.sepay.vn/vi/sepay-webhooks/cau-hinh-ma-thanh-toan), đặt tiền tố **FS**, hậu tố **Số và chữ**, tối thiểu và tối đa đều **16**. Mã nằm trong nội dung VietQR, ví điện tử cần hỗ trợ chuyển khoản VietQR và giữ nguyên nội dung.
5. Tạo một webhook cho mỗi cửa hàng. Chọn đúng tài khoản, tiền vào, POST JSON, [HMAC-SHA256](https://developer.sepay.vn/vi/sepay-webhooks/xac-thuc). Dùng URL `https://fosales-api.fotech.solutions/api/payments/sepay/<UUID_CUA_HANG>`. Khi chạy local cần URL HTTPS công khai chuyển tiếp đến BE local. Không dùng localhost làm đích trên SePay. Giữ nguyên body và hai header `X-SePay-Signature`, `X-SePay-Timestamp` khi qua proxy. Đồng bộ giờ máy chủ.
6. Thêm biến sau vào `.env.local` của BE khi phát triển, hoặc `.env.production` khi dùng Compose. Với Node chạy trực tiếp, cấu hình biến môi trường của tiến trình BE. Thay các giá trị trong dấu <> trước khi chạy. Khóa bí mật HMAC phải khớp với SePay, dài ít nhất 32 ký tự và riêng cho từng webhook. Không đưa khóa vào FE hoặc Git.

```dotenv
SEPAY_STORES='{"<UUID_CUA_HANG>":{"bin":"970436","account":"<SO_TAI_KHOAN>","gateway":"Vietcombank","secret":"<KHOA_HMAC>"}}'
```

Thêm các UUID khác làm khóa trong cùng đối tượng JSON. `gateway` theo trường cùng tên trên webhook. Dùng chuỗi cho số tài khoản để giữ số 0 đầu. Nếu SePay gửi riêng tài khoản chính và VA, thêm `primaryAccount` bằng `accountNumber` và đặt `account` bằng `subAccount` (VA nhận tiền). Chỉ dùng số tài khoản VietQR 4–19 chữ số. Cấu hình trống `{}` tắt tạo đơn QR. Khởi động lại BE hoặc tạo lại container api. Trạng thái trên giao diện cho biết cấu hình khớp, chưa xác minh được kết nối ngân hàng.

**Kiểm tra sau khi cấu hình**

- Gửi thử webhook. BE trả HTTP 201 với `{"success":true}` cho thông báo hợp lệ. ID 0 không ghi nhận tiền. Phản hồi 201 chỉ xác nhận tiếp nhận. Chữ ký sai hoặc lệch giờ hơn 5 phút trả 401.
- Tạo đơn mới, quét QR rồi chuyển đúng số tiền và nội dung. Màn hình POS đọc trạng thái BE mỗi 5 giây. **Kiểm tra giao dịch** đọc ngay kết quả webhook đã lưu. Nếu webhook lỗi, kiểm tra nhật ký SePay và gửi lại từ SePay. Không yêu cầu khách chuyển lại khi đã trừ tiền.
- Gửi lại cùng giao dịch để kiểm tra chỉ một lần cộng điểm. Đơn giao hàng chuyển khoản cần thêm bước hoàn tất giao hàng. Đơn COD giữ quy trình thu tiền khi giao.
- Sai số tiền, mã không khớp, đơn hủy hoặc chuyển lần hai cần đối soát. Không tự gộp giao dịch, hoàn tiền hoặc chuyển sang đơn khác. Trước khi đổi tài khoản nhận, đối soát các đơn còn chờ. Giữ lịch sử `public.sepay_events` và `public.sepay_intents` khi sao lưu và khôi phục DB.
- Có thể tra cứu nội bộ bằng câu lệnh chỉ đọc dưới đây sau khi thay UUID thật. Không chia sẻ thông tin giao dịch với bên ngoài.

```sql
SELECT created_at, event_id, code, amount, status, reference
FROM public.sepay_events
WHERE store_id = '<UUID_CUA_HANG>'::uuid AND status <> 'settled'
ORDER BY created_at DESC LIMIT 50;
```
