# FoSales API

Backend cho hệ thống POS bán lẻ FoSales: NestJS 11 (Fastify) + PostgreSQL + Prisma. Giai đoạn hiện tại gồm khung dự án và module xác thực (Auth) dùng cookie.

## Triển khai VPS

Xem [hướng dẫn production](DEPLOY.md) để triển khai FE, API, PostgreSQL, HTTPS và sao lưu.

## Chạy nhanh (dev)

Yêu cầu: Node.js 22 LTS, Docker.

```bash
npm install
cp -n .env.example .env.local   # đặt JWT_SECRET riêng cho local (>= 32 byte)
docker compose up -d            # Postgres 17 (tạo sẵn DB fosales và fosales_test)
npx dotenv -e .env.local -o --no-expand -- npm run prisma:deploy
npx dotenv -e .env.local -o --no-expand -- npm run seed  # tùy chọn, chỉ cho DB dev mới
npm run start:dev
```

`npm run start:dev` ưu tiên `.env.local` và dùng `.env` cho biến còn thiếu. Sau khi sửa cấu hình, dừng và chạy lại lệnh. `npm run start:prod` chỉ dùng môi trường của tiến trình và `.env`.

- API: `http://localhost:3000/api`
- Swagger: `http://localhost:3000/api/docs` (chỉ bật khi `NODE_ENV` là `development` hoặc `staging`). Ở development, `npm run start:dev` tự mở trang này trên trình duyệt một lần mỗi phiên watch; đặt `OPEN_SWAGGER=false` để tắt
- Healthcheck: `GET /api/health`
- Thử API trên Swagger: gọi `POST /auth/login` trước. Sau đó trình duyệt tự gửi cookie, còn Swagger tự đọc cookie `fs_csrf` và gắn header `X-CSRF-Token` cho các request POST/PUT/PATCH/DELETE.

Tài khoản seed (mật khẩu `123456`, chỉ dev):

| Username | Tên | Vai trò | SĐT |
|---|---|---|---|
| admin | Khánh Duy | admin | 0909000111 |
| quanly | Quốc Huy | manager | 0909000222 |
| thungan | Minh Thư | cashier | 0909000333 |

Tạo `JWT_SECRET` ngẫu nhiên: `node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"`.

## Lệnh

| Lệnh | Mô tả |
|---|---|
| `npm run start:dev` | Chạy dev có watch |
| `npm run build` / `npm start` | Build và chạy bản dist |
| `npm run prisma:migrate` | Tạo/áp migration (dev) |
| `npm run prisma:deploy` | Áp migration (production) |
| `npm run seed` | Seed dữ liệu dev (từ chối chạy nếu `NODE_ENV` khác `development`) |
| `npm run test:e2e` | Đẩy schema vào DB `fosales_test` rồi chạy test e2e Auth |
| `npm run typecheck` | Kiểm tra kiểu TypeScript |

## Biến môi trường

Ứng dụng validate env bằng zod lúc khởi động; thiếu hoặc sai biến bắt buộc thì không chạy.

| Biến | Bắt buộc | Ví dụ | Ghi chú |
|---|---|---|---|
| `NODE_ENV` | ✓ | `development` | `development` \| `test` \| `staging` \| `production` |
| `PORT` | | `3000` | |
| `DATABASE_URL` | ✓ | `postgresql://fosales:fosales@localhost:5432/fosales?schema=public` | |
| `JWT_SECRET` | ✓ | | HS256, tối thiểu 32 byte |
| `COOKIE_DOMAIN` | | | Bỏ qua hoặc để trống để trình duyệt giới hạn cookie vào host trả về phản hồi. Nếu đặt, chỉ nhập tên miền, không kèm giao thức, cổng hoặc đường dẫn. |
| `CORS_ORIGINS` | ✓ | `https://app.fosales.vn` | Danh sách origin, phân tách bằng dấu phẩy. Dùng cho CORS và kiểm tra `Origin` |
| `ACCESS_TTL` | ✓ | `15m` | Số giây hoặc `s`/`m`/`h`/`d` |
| `REFRESH_TTL_REMEMBER` | ✓ | `30d` | Khi `remember = true` |
| `REFRESH_TTL_SESSION` | ✓ | `12h` | Khi `remember = false` |
| `TRUST_PROXY` | | `false` | `true`, số hop (`1`), hoặc danh sách IP/CIDR của proxy. Đặt đúng để lấy IP thật cho rate-limit và audit |
| `LOG_LEVEL` | | `info` | `fatal`…`trace`, `silent` |
| `OPEN_SWAGGER` | | `true` | Chỉ có tác dụng khi `NODE_ENV=development`: tự mở Swagger khi khởi động |

## Endpoint Auth (prefix `/api`)

| Method | Path | Đăng nhập | CSRF | Ghi chú |
|---|---|---|---|---|
| POST | `/auth/login` | | Origin | `{ username, password, remember }`, `username` nhận cả SĐT. 10 req/phút/IP |
| POST | `/auth/refresh` | | ✓ | Xoay refresh token |
| POST | `/auth/logout` | | ✓ | 204 |
| POST | `/auth/logout-all` | ✓ | ✓ | 204 |
| GET | `/auth/me` | ✓ | | Khôi phục phiên khi F5 |
| GET | `/auth/sessions` | ✓ | | Danh sách thiết bị |
| DELETE | `/auth/sessions/:id` | ✓ | ✓ | 204, thu hồi cả chuỗi token của thiết bị đó |
| POST | `/auth/change-password` | ✓ | ✓ | Trả `{ user, expiresAt, csrfToken }` và cấp phiên mới cho thiết bị hiện tại |
| POST | `/auth/forgot-password` | | Origin | Luôn trả `{ maskedTarget }`. 5 req/15 phút/IP |
| POST | `/auth/reset-password` | | Origin | `{ account, otp, newPassword }`, 204. 5 req/15 phút/IP |

`login`, `refresh`, `change-password` trả `{ user, expiresAt, csrfToken }`; `expiresAt` là thời điểm access token hết hạn. Token không bao giờ nằm trong body.

Guard mặc định bắt buộc đăng nhập cho mọi route; dùng `@Public()` để mở, `@Roles('admin', 'manager')` để giới hạn vai trò, `@CurrentUser()` để lấy `{ id, role, storeId, sid }`.

## Endpoint Profile (prefix `/api`, cần đăng nhập)

| Method | Path | Ghi chú |
|---|---|---|
| GET | `/profile` | `{ id, username, phone, name, role, storeId, store: { id, code, name }, lastLoginAt, passwordChangedAt, createdAt }` |
| PATCH | `/profile` | `{ name?, phone?, currentPassword? }`. Họ tên 2–100 ký tự (tự gộp khoảng trắng). Đổi SĐT bắt buộc `currentPassword` (SĐT dùng nhận OTP khôi phục), chấp nhận `0xxx`/`+84xxx`, trùng SĐT trả `409 PHONE_TAKEN`. Trả hồ sơ mới, ghi audit `PROFILE_UPDATED` (chỉ lưu tên trường) |

Đổi mật khẩu và quản lý thiết bị vẫn ở `/auth/change-password`, `/auth/sessions`.

## Endpoint Danh mục & Đơn vị tính (prefix `/api`)

Dùng chung cho cả chuỗi. `GET` cho mọi vai trò đã đăng nhập; `POST/PATCH/PUT/DELETE` chỉ `admin`, `manager` (còn lại `403 AUTH_FORBIDDEN`).

| Method | Path | Ghi chú |
|---|---|---|
| GET | `/categories` | `?withCount=true` (mặc định), `?status=active\|inactive`. Sắp `sortOrder`, rồi tên (tiếng Việt) |
| POST | `/categories` | `{ name, description?, icon?, color?, status? }` → 201, `sortOrder = max + 1` |
| PATCH | `/categories/:id` | Sửa một phần |
| PUT | `/categories/order` | `{ ids }` là hoán vị đủ mọi danh mục → 204 (1 câu `UPDATE … unnest`) |
| DELETE | `/categories/:id` | `?moveTo=<id>` khi còn sản phẩm → 204 |
| GET | `/units` | `?withCount=true`. Sắp theo tên (tiếng Việt) |
| POST | `/units` | `{ name, description? }` → 201 |
| PATCH | `/units/:id` | Sửa một phần |
| DELETE | `/units/:id` | `?replaceWith=<id>` khi đang dùng → 204 |

- Tên danh mục 1–50 ký tự, đơn vị 1–20 (tự gộp khoảng trắng); mô tả ≤ 255, chuỗi rỗng lưu `null`.
- Chống trùng tên không phân biệt dấu/hoa thường qua cột `nameKey` (unique): "Đồ uống" trùng "do uong".
- `icon`, `color`, `status` hợp lệ: xem `src/modules/catalog/catalog.constants.ts` (`CATEGORY_ICONS`, `CATEGORY_COLORS`, `CATEGORY_STATUSES`).
- `productCount` đếm sản phẩm chưa xóa bằng `_count` trong cùng truy vấn. Xóa danh mục/đơn vị: sản phẩm đã xóa mềm được chuyển theo `moveTo`/`replaceWith`, hoặc gỡ liên kết (`NULL`) nếu không có.
- Mã lỗi: `CATEGORY_NOT_FOUND`/`UNIT_NOT_FOUND` (404), `*_NAME_TAKEN` và `*_IN_USE` (409, `details.productCount`), `CATEGORY_MOVE_TARGET_INVALID`, `UNIT_REPLACE_TARGET_INVALID`, `CATEGORY_ORDER_INVALID` (400).
- Audit: `CATEGORY_CREATED/UPDATED/DELETED/REORDERED`, `UNIT_CREATED/UPDATED/DELETED`.

## Endpoint Sản phẩm (prefix `/api`)

Danh mục sản phẩm dùng chung toàn chuỗi; tồn kho tách theo cửa hàng (`product_stocks`), mọi API trả `stock` là tồn tại cửa hàng của người đang đăng nhập. `GET` cho mọi vai trò; ghi chỉ `admin`, `manager`. Thu ngân không nhận `costPrice`.

| Method | Path | Ghi chú |
|---|---|---|
| GET | `/products` | `keyword` (không dấu), `categoryId`, `status`, `stock=in-stock\|low\|out`, `sort=newest\|name\|price-desc\|price-asc\|stock-asc`, `page`, `pageSize` (≤100) → `{ items, total, page, pageSize }` |
| GET | `/products/stats` | `categoryId?`, `status?` → `{ total, active, inventoryValue, inventoryUnits, low, out }` |
| GET | `/products/sellable` | Cho POS: đang bán, chưa xóa, danh mục đang hoạt động |
| GET | `/products/options` | `keyword?`, `limit?` (≤200), `ids?` (csv) → bản gọn cho ô chọn sản phẩm |
| GET | `/products/lookup` | `code` = mã vạch hoặc SKU → 404 `PRODUCT_NOT_FOUND` |
| GET | `/products/:id` | |
| POST | `/products` | SKU bỏ trống → tự sinh `SPxxxx` (khóa advisory); `initialStock > 0` → movement `initial` |
| PATCH | `/products/:id` | Sửa một phần; `stock` khác tồn hiện tại → movement `adjust_in/adjust_out` |
| PATCH | `/products/status` | `{ ids (1–200), status }` → `{ updated }` |
| POST | `/products/bulk-delete` | `{ ids (1–200) }` → `{ deleted, withStock }` (xóa mềm) |
| POST | `/uploads/images` | multipart `file` (PNG/JPEG/WebP/GIF ≤ 5MB, kiểm tra magic bytes) → 201 `{ url }`; 30 ảnh/phút/IP |

- Tiền là số nguyên VND. SKU lưu viết hoa; mã vạch 8–14 số, 13 số phải đúng số kiểm tra EAN-13.
- Xóa là xóa mềm (`deletedAt`). SKU/mã vạch chỉ unique trong các sản phẩm chưa xóa nhờ cột `skuKey`/`barcodeKey` (`@unique`, đặt `NULL` khi xóa), nên tạo lại được SKU cũ.
- Mọi thay đổi tồn đi qua `StockLedger.setQuantity` (khóa dòng `FOR UPDATE`, ghi `stock_movements` before/after) trong cùng transaction.
- Danh sách/thống kê dùng một truy vấn SQL (LEFT JOIN tồn của cửa hàng) để lọc tồn và sắp theo tồn; sắp theo tên dùng `search_key` (tên bỏ dấu).
- Mã lỗi: `PRODUCT_NOT_FOUND` (404), `PRODUCT_SKU_TAKEN`/`PRODUCT_BARCODE_TAKEN` (409), `PRODUCT_BARCODE_INVALID`, `PRODUCT_CATEGORY_INVALID`, `PRODUCT_UNIT_INVALID`, `PRODUCT_ORIGINAL_PRICE_INVALID`, `IMAGE_REQUIRED`, `IMAGE_INVALID` (400), `IMAGE_TOO_LARGE` (413).
- Audit: `PRODUCT_CREATED/UPDATED/STATUS_CHANGED/DELETED`, `STOCK_ADJUSTED`, `IMAGE_UPLOADED`.

### Lưu ảnh

Ảnh được xoay theo EXIF, thu về cạnh dài tối đa 800px, chuyển WebP chất lượng 82, bỏ metadata, đặt tên bằng UUID.

| Biến | Mặc định | Ghi chú |
|---|---|---|
| `STORAGE_DRIVER` | `local` | `local` hoặc `s3` |
| `UPLOAD_DIR` | `uploads` | Thư mục lưu khi `local`, phục vụ tại `/api/uploads/files/<tên>` (cache 1 năm, immutable) |
| `S3_ENDPOINT` | | Bỏ trống với AWS; R2/MinIO điền endpoint |
| `S3_REGION` | `auto` | |
| `S3_BUCKET`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`, `S3_PUBLIC_URL` | | Bắt buộc khi `s3`; URL trả về là `S3_PUBLIC_URL/products/<tên>` |

Khi dùng S3, frontend cần cho phép domain `S3_PUBLIC_URL` trong `img-src` của CSP. Việc dọn ảnh không gắn vào sản phẩm nào sau 24 giờ chưa làm (cần job định kỳ).

## Endpoint Tồn kho (prefix `/api`, chỉ `admin`/`manager`)

Mọi số liệu tính theo cửa hàng của người đang đăng nhập. Mọi thay đổi tồn đi qua `StockLedger.apply` (`src/modules/stock`): khóa dòng `product_stocks` (`FOR UPDATE`, tạo nếu chưa có), không cho âm (trừ khi `allowNegative`), cập nhật `quantity` + `lastMovementAt`, ghi `stock_movements` before/after. Sản phẩm, tồn kho và sau này đơn hàng/nhập hàng dùng chung.

| Method | Path | Ghi chú |
|---|---|---|
| GET | `/inventory` | `keyword`, `categoryId`, `level=ok\|low\|out\|slow`, `sort=value-desc\|stock-asc\|stock-desc\|recent\|name`, `page`, `pageSize` (≤100) → `{ items, total, page, pageSize, levelCounts }` (`levelCounts` bỏ qua `level`) |
| GET | `/inventory/stats` | `{ stockValue, skuCount, units, low, out, slow }` toàn cửa hàng |
| GET | `/inventory/movements` | `keyword` (tên/SKU/mã vạch/chứng từ), `type=all\|in\|out\|sale\|return\|import\|adjust-in\|adjust-out\|initial`, `productId`, `from`, `to` (ISO, `to` không bao gồm) → `{ items, total, page, pageSize, summary: { inQty, outQty } }` |
| POST | `/inventory/adjust` | `{ productId, mode: increase\|decrease\|set, quantity, reason, note?, expectedStock? }`, header `Idempotency-Key` tùy chọn (24h) → 201 `{ item, movement }` |
| GET | `/inventory/:productId` | `days` (≤90, mặc định 30) → `{ item, series: { date, stock }[], recent }` |
| PATCH | `/inventory/:productId/min-stock` | `{ minStock }` → `InventoryItem` |

- `InventoryItem` = sản phẩm (kèm `costPrice`) + `minStockValue`, `stockValue = max(stock,0) × (costPrice ?? price)`, `level` (`out` ≤ 0, `low` ≤ minStock, còn lại `ok`), `soldLast30` (tổng bán 30 ngày, không trừ trả hàng), `slow` (còn hàng nhưng không bán trong 30 ngày), `lastMovementAt`.
- Danh sách, đếm theo mức và thống kê là một câu SQL (CTE bán 30 ngày + LEFT JOIN tồn cửa hàng), `levelCounts` dùng `COUNT(*) FILTER`.
- `series`: tồn cuối mỗi ngày theo giờ Việt Nam (UTC+7), cũ → mới, ngày cuối là tồn hiện tại, `date` dạng `YYYY-MM-DD`.
- Movement trả `type` dạng `adjust-in`/`adjust-out`, `createdBy` là tên người thực hiện, tên/SKU lấy theo sản phẩm hiện tại (kể cả đã xóa mềm).
- Mã lỗi: `INVENTORY_PRODUCT_NOT_FOUND` (404), `INVENTORY_INSUFFICIENT_STOCK` và `INVENTORY_STOCK_CHANGED` (409, `details.current`), `INVENTORY_NO_CHANGE` (400), `IDEMPOTENCY_KEY_INVALID` (400), `IDEMPOTENCY_KEY_REUSED` (409).
- Audit: `STOCK_ADJUSTED` (productId, mode, before, after, reason), `MIN_STOCK_UPDATED`.
- Seed sinh lịch sử 60 ngày cho 29 sản phẩm mẫu (nhập `PN…`, bán `HD…`, trả hàng, hư hỏng), sinh ngược từ tồn hiện tại nên tồn cuối luôn khớp; chạy lại không nhân đôi.
- Migration thêm `last_movement_at`: dán `prisma/sql/backfill-last-movement.sql` vào cuối file migration trước khi áp dụng (xem phần chạy migration).

## Endpoint Nhà cung cấp (prefix `/api`, chỉ `admin`/`manager`)

Nhà cung cấp và công nợ dùng chung toàn chuỗi. Công nợ chỉ thay đổi qua `SupplierLedger.apply(tx, { supplierId, kind, amount, code, label, refType?, refId?, occurredAt?, userId, allowNegative? })` (`src/modules/suppliers`): khóa dòng `suppliers` (`FOR UPDATE`), chặn nợ âm (`409 SUPPLIER_PAYMENT_EXCEEDS_DEBT`, `details.debt`), cập nhật `debt`, ghi bút toán có `balanceAfter`; `receipt` tự chốt `dueAt = occurredAt + paymentTermDays`. Module Nhập hàng gọi hàm này với `receipt`/`return`.

| Method | Path | Ghi chú |
|---|---|---|
| GET | `/suppliers` | `keyword` (không dấu, bỏ khoảng trắng: tên/mã/liên hệ/SĐT/MST/email), `tab=active\|suspended\|inactive\|debt`, `categoryId`, `sort=newest\|name\|debt\|purchased`, `page`, `pageSize` → `{ items, total, page, pageSize, tabCounts }` |
| GET | `/suppliers/stats` | `{ total, active, suspended, purchased30, openOrders, debt, debtors, overdue, overdueCount }` |
| GET | `/suppliers/options` | `status` (mặc định `active`), `categoryId` → bản gọn cho ô chọn NCC |
| GET | `/suppliers/next-code` | `{ code: 'NCC008' }` |
| GET | `/suppliers/:id` | `Supplier & { summary }` |
| POST | `/suppliers` | Mã trống → tự sinh `NCCxxx` (advisory lock) → 201 |
| PATCH | `/suppliers/:id` | Sửa một phần; `categoryIds` thay toàn bộ |
| PATCH | `/suppliers/:id/status` | `{ status, reason?, until? }`; `suspended` cần lý do, `until` ở tương lai |
| DELETE | `/suppliers/:id` | Chỉ khi chưa có bút toán/phiếu chi/đơn đặt hàng → 204; ngược lại `409 SUPPLIER_HAS_TRANSACTIONS` |
| GET | `/suppliers/:id/ledger` | `page`, `pageSize`, `from`, `to` → bút toán mới nhất trước (`balance` = số dư sau bút toán) |
| GET | `/suppliers/:id/payments` | Phiếu chi, `paidBy` là tên người chi |
| POST | `/suppliers/:id/payments` | `{ amount, method: cash\|transfer, reference?, note? }`, header `Idempotency-Key` → 201 `{ payment, supplier }`; mã `PCyyMMdd-0001` |
| GET | `/suppliers/:id/top-products` | `limit` (mặc định 8) → từ dòng phiếu nhập: `qty` = Σ acceptedQty, `value` = Σ acceptedQty × unitCost, `lastCost` = giá dòng mới nhất |

- `summary`: `purchased` = Σ phiếu nhập − Σ trả hàng; `paid` = Σ thanh toán; `debt`; `overdue` phân bổ FIFO (mọi khoản giảm nợ trừ dần vào phiếu nhập theo thời gian, phần còn lại của phiếu đã quá hạn); `nextDueAt`; `lastReceiptAt`; `orderCount` = số đơn khác `draft`, `openOrders` = đơn `ordered|receiving|partial` (`stats.openOrders` = tổng). Danh sách/tab/thống kê là một CTE SQL (window function).
- NCC tạm ngưng có `suspendedUntil` đã qua được tự chuyển về `active` ngay khi đọc (list/detail/options/stats).
- Tiền của NCC lưu `BIGINT` (Int của PostgreSQL chỉ tới ~2,1 tỷ, không đủ cho hạn mức thanh toán 10 tỷ), trả về JSON dạng số.
- Mã lỗi: `SUPPLIER_NOT_FOUND` (404); `SUPPLIER_CODE_TAKEN`, `SUPPLIER_NAME_TAKEN`, `SUPPLIER_PHONE_TAKEN`, `SUPPLIER_TAX_CODE_TAKEN`, `SUPPLIER_HAS_TRANSACTIONS`, `SUPPLIER_PAYMENT_EXCEEDS_DEBT`, `SUPPLIER_NOT_ACTIVE` (409); `SUPPLIER_CATEGORY_INVALID` (400).
- Audit: `SUPPLIER_CREATED/UPDATED/STATUS_CHANGED/DELETED`, `SUPPLIER_PAYMENT_CREATED`.

## Endpoint Nhập hàng (prefix `/api`, chỉ `admin`/`manager`)

Đơn đặt hàng NCC gắn `storeId` của user. Trạng thái: `draft → ordered → receiving → partial/completed`, `draft|ordered → cancelled`. Mã do server sinh theo ngày (giờ VN, advisory lock): đơn `DHyyMMdd-0001`, phiếu nhập `PNyyMMdd-0001` (`src/common/daily-code.ts`, dùng chung với phiếu chi `PC`).

| Method | Path | Ghi chú |
|---|---|---|
| GET | `/purchase-orders` | `keyword` (không dấu: mã đơn, NCC, tên/SKU/barcode SP trong đơn), `tab=open\|all\|draft\|ordered\|partial\|completed\|cancelled` (mặc định `open`; `ordered` gồm `receiving`), `supplierId`, `overdue=true`, `from`, `to`, `page`, `pageSize` → `{ items, total, page, pageSize, tabCounts }`; tab `open` sắp theo `expectedDate` tăng dần |
| GET | `/purchase-orders/summary` | `{ open, overdue, receiving, draft }` |
| GET | `/purchase-orders/suggestions` | `supplierId`, `limit` → SP có tồn ≤ `minStock` thuộc danh mục NCC; `orderedQty = max(minStock×3 − stock, minStock)`, `unitCost` = giá nhập gần nhất từ NCC → `costPrice` → `round(price×0.75)` |
| GET | `/purchase-orders/:id` | Đơn đầy đủ: `items`, `history`, `receipts`, `draftReceipt`, `draftVersion`, `totals` |
| POST | `/purchase-orders` | `{ supplierId, expectedDate, items[{ productId, orderedQty, unitCost, packSize? }], discount?, note?, place? }` → 201 |
| PATCH | `/purchase-orders/:id` | Chỉ khi `draft` (ngược lại `409 PURCHASE_INVALID_STATUS`) |
| POST | `/purchase-orders/:id/place` | `draft → ordered` |
| POST | `/purchase-orders/:id/cancel` | `{ reason }`; `draft\|ordered → cancelled` |
| PUT | `/purchase-orders/:id/receiving` | Body = `ReceivingDraft` của FE (≤ 1MB, `lines` ≤ 500, `scans` ≤ 50), header `If-Match: <version>` tùy chọn, `?takeover=true` → `{ order, version }`; status → `receiving` |
| DELETE | `/purchase-orders/:id/receiving` | Bỏ nháp → `partial` (nếu đã có phiếu nhập) hoặc `ordered` |
| POST | `/purchase-orders/:id/receive` | Header **bắt buộc** `Idempotency-Key`; `{ checkIn, lines, note?, approvedBy? }` → 201 `{ order, receipt }` |
| GET | `/goods-receipts` | `supplierId`, `poId`, `keyword` (mã PN/DH, số chứng từ NCC), `from`, `to`, `page`, `pageSize` |
| GET | `/goods-receipts/:id` | Phiếu nhập + `poCode`, `supplierName`, `supplier { code, address, taxCode, phone }` (in phiếu) |

- Phiên kiểm đếm khóa theo người đang giữ: người khác lưu/nhận trong 10 phút kể từ lần lưu cuối → `409 PURCHASE_RECEIVING_LOCKED` (`details { by, since }`); `If-Match` lệch → `409 PURCHASE_RECEIVING_CONFLICT` (`details.version`).
- Nhận hàng (một transaction, khóa đơn `FOR UPDATE`): server tự tính lại `acceptedQty`/`returnedQty` theo công thức FE → tạo phiếu nhập → `StockLedger.apply` type `import` (refCode = mã PN, note lô/HSD) → giá vốn bình quân `round100((tồn×giá cũ + SL×giá nhập)/(tồn+SL))` → cập nhật dòng đơn (thiếu + `cancel` → `orderedQty = receivedQty`; dòng ngoài đơn được nhận → thêm dòng) → `SupplierLedger.apply` `receipt` (`dueAt` theo kỳ hạn NCC) → `partial`/`completed`.
- Chiết khấu đơn phân bổ theo giá trị: phiếu = `round(discount × gross / subtotal)`, phiếu hoàn tất nhận phần còn lại.
- Chênh lệch giá trị nhận so với giá trị còn chờ > 5% mà thiếu `approvedBy` → `400 PURCHASE_APPROVAL_REQUIRED` (`details { expectedValue, acceptedValue }`).
- Mã lỗi khác: `PURCHASE_ORDER_NOT_FOUND`, `GOODS_RECEIPT_NOT_FOUND` (404); `PURCHASE_ITEMS_REQUIRED`, `PURCHASE_PRODUCT_INVALID`, `PURCHASE_DISCOUNT_INVALID`, `PURCHASE_LINE_INVALID`, `PURCHASE_RECEIVE_EMPTY`, `IDEMPOTENCY_KEY_REQUIRED` (400); `SUPPLIER_NOT_ACTIVE` (409).
- Audit: `PURCHASE_ORDER_CREATED/UPDATED/PLACED/CANCELLED`, `PURCHASE_RECEIVING_DISCARDED`, `GOODS_RECEIVED`.
- Seed (`prisma/seed-purchasing.ts`) tạo 11 đơn giống mock FE bằng chính service (tồn kho, giá vốn, công nợ đúng), sau đó chỉ lùi ngày tạo/nhận.

## Endpoint Khách hàng & Thành viên (prefix `/api`)

Khách hàng và cấu hình thành viên dùng chung toàn chuỗi. Điểm chỉ đổi qua `PointLedger.apply(tx, { customerId, type, points, refCode?, reason?, userId, allowNegative? })` (khóa `customers` `FOR UPDATE`, ghi `point_logs` kèm `balance`, âm → `409 CUSTOMER_POINTS_INSUFFICIENT`). Chi tiêu và hạng chỉ đổi qua `MembershipService` (`applyOrder`, `revokeOrder`, `redeem`, `discountFor`, `refreshTier`) — module Đơn hàng sẽ gọi các hàm này. Hạng = hạng có `minSpent` lớn nhất ≤ `legacySpent + spent`, tính lại mỗi khi chi tiêu hoặc cấu hình đổi.

| Method | Path | Quyền | Ghi chú |
|---|---|---|---|
| GET | `/customers` | manager | `keyword` (không dấu: tên/mã/email; chỉ số ≥ 3 chữ số → SĐT/mã), `tier`, `segment=birthday\|new30\|inactive60\|blocked`, `sort=newest\|spent\|points\|recent\|name`, `page`, `pageSize` → `{ items, total, page, pageSize, tierCounts }` (`tierCounts` bỏ qua `tier`) |
| GET | `/customers/stats` | manager | `{ total, new30, active30, returning, points, birthday }` |
| GET | `/customers/search` | mọi role | `q`, `limit` (≤ 50) → `CustomerLite[]`, chỉ khách active, khớp SĐT/mã chính xác lên đầu |
| GET | `/customers/lookup` | mọi role | `phone` hoặc `code` → `CustomerLite`; không có → 404, bị khóa → `409 CUSTOMER_BLOCKED` |
| GET | `/customers/:id` | manager | `CustomerWithStats` (`stats`, `totalSpent`, `nextTier`) |
| POST | `/customers` | mọi role | Mã `KH000001` tự sinh; SĐT chuẩn hóa `+84/84 → 0`; cashier chỉ gửi được name/phone/email/gender/birthday (field khác bị bỏ qua) và nhận `CustomerLite`; `legacySpent`, `openingPoints` chỉ admin |
| PATCH | `/customers/:id` | manager | Sửa một phần; `legacySpent` chỉ admin, đổi → tính lại hạng |
| PATCH | `/customers/:id/status` | manager | `{ status: active\|blocked, reason? }` |
| DELETE | `/customers/:id` | manager | 204; có đơn hoặc log điểm khác `opening` → `409 CUSTOMER_HAS_TRANSACTIONS` (`details { orders, pointLogs }`) |
| GET | `/customers/:id/points` | manager | `page`, `pageSize`, `type` → lịch sử điểm mới nhất trước |
| POST | `/customers/:id/points` | manager | `{ points, type: adjust\|redeem, reason }`, header `Idempotency-Key` → 201 `{ customer, log }`; `redeem` luôn trừ `\|points\|` |
| GET | `/customers/:id/orders` | manager | Đơn của khách (mới nhất trước) |
| GET | `/membership` | mọi role | `{ amountPerPoint, pointValue, tiers[] }` (cache 60 giây; tự tạo cấu hình mặc định nếu DB trống) |
| PUT | `/membership` | admin | Thay toàn bộ cấu hình → `{ settings, changedTiers }`; sai → `400 MEMBERSHIP_INVALID` (`details { field, tier? }`) |

- `legacySpent`, `spent`, `minSpent` lưu `BIGINT` (vượt giới hạn Int4 2,1 tỷ), JSON trả số.
- Mã lỗi: `CUSTOMER_NOT_FOUND` (404); `CUSTOMER_PHONE_TAKEN` (`details { customerId, name }`), `CUSTOMER_BLOCKED`, `CUSTOMER_POINTS_INSUFFICIENT`, `CUSTOMER_HAS_TRANSACTIONS` (409); `MEMBERSHIP_INVALID` (400); field chỉ dành cho admin → 403 `AUTH_FORBIDDEN`.
- Audit: `CUSTOMER_CREATED/UPDATED/STATUS_CHANGED/DELETED`, `POINTS_ADJUSTED`, `MEMBERSHIP_UPDATED`.
- Seed (`prisma/seed-customers.ts`): cấu hình mặc định + 24 khách từ mock FE qua chính service; điểm đầu kỳ = `floor(legacySpent / amountPerPoint)` (log `opening`), khách bị khóa không có điểm.

## Endpoint Voucher / Khuyến mãi (prefix `/api`)

Voucher là một loại khuyến mãi (`Promotion.kind = voucher`); bảng `promotions` sẽ dùng tiếp cho KM sản phẩm / hóa đơn / quà tặng. Hiện API chỉ cho tạo `kind = voucher`.

| Method | Path | Quyền | Ghi chú |
|---|---|---|---|
| GET | `/promotions` | manager | `kind`, `keyword` (không dấu: mã/tên), `status=draft\|scheduled\|running\|paused\|ended`, `sort=newest\|ending\|usage`, `page`, `pageSize` → `{ items, total, page, pageSize, statusCounts }` |
| GET | `/promotions/generate-code` | manager | `prefix` (≤ 14 ký tự) → `{ code }` chưa trùng (6 ký tự ngẫu nhiên, bỏ I/O/0/1) |
| POST | `/promotions/vouchers/validate` | mọi role | `{ code, customerId?, cartTotal? }` → 200 `Voucher`; giới hạn 20 lần/phút/người dùng (429 `RATE_LIMITED`) |
| GET | `/promotions/:id` | manager | Chi tiết + `status` + `usage { count, discount, revenue, last30Count, last30Discount, lastUsedAt }` |
| POST | `/promotions` | manager | `{ code, name, description?, discountType, discountValue, maxDiscount?, minOrder?, scope?, usageLimit?, perCustomerLimit?, stackable?, startAt, endAt?, activate? }` → 201 |
| PATCH | `/promotions/:id` | manager | Sửa một phần (+ `activate`); đã có lượt dùng → không sửa `code/discountType/discountValue/scope` (409 `PROMOTION_LOCKED_FIELDS`) |
| PATCH | `/promotions/:id/state` | manager | `{ state: active\|paused\|ended }`; kích hoạt lại khi đã hết hạn/hết lượt → 409 `PROMOTION_INVALID_STATE` |
| DELETE | `/promotions/:id` | manager | Chỉ khi chưa từng có lượt dùng → 204; ngược lại 409 `PROMOTION_IN_USE` |
| GET | `/promotions/:id/redemptions` | manager | Lịch sử dùng mã (kể cả lượt đã thu hồi, có `revokedAt`) |

- Trạng thái hiển thị (`status`): `draft/paused/ended` theo `state`; `active` → `scheduled` (chưa tới `startAt`) / `ended` (quá `endAt` hoặc `usedCount ≥ usageLimit`) / `running`.
- Validate kiểm tra theo thứ tự: `VOUCHER_NOT_FOUND` (404; gồm nháp) → `VOUCHER_NOT_STARTED` → `VOUCHER_PAUSED` → `VOUCHER_USED_UP` / `VOUCHER_EXPIRED` → `VOUCHER_MEMBER_ONLY` → `CUSTOMER_BLOCKED` → `VOUCHER_CUSTOMER_LIMIT` (409). Không chặn `minOrder`/phạm vi ở bước này.
- Dịch vụ cho module Đơn hàng: `VoucherService.redeem(tx, { code, customerId?, orderId, orderCode, lines[{ productId, categoryId, price, quantity, discount }], subtotalAfterItems, orderPromo?, memberDiscount?, userId })` → `{ promotion, discount, dropOrderPromo, revenue, redemptionId }` (khóa `FOR UPDATE`, kiểm tra lại toàn bộ, tính như `priceCart`, lỗi `VOUCHER_SCOPE_MISMATCH` / `VOUCHER_MIN_ORDER` (`details.missing`) / `VOUCHER_NOT_STACKABLE`); `dropOrderPromo = true` nghĩa là voucher không dùng chung và lợi hơn → đơn phải bỏ KM hóa đơn và tính lại ưu đãi hạng. `VoucherService.revoke(tx, { orderId })` trả lượt.
- Audit: `PROMOTION_CREATED/UPDATED/STATE_CHANGED/DELETED`.
- Seed (`prisma/seed-promotions.ts`): 8 voucher của mock FE + `FLASH5K` (hết lượt, 3 lượt dùng mẫu `HDSEED-000x`) + `CUOITUAN5` (tạm dừng).

## Endpoint Đơn hàng / Thanh toán / Trả hàng (prefix `/api`)

Server là nguồn sự thật về giá: `PricingService` port `priceCart` của FE (KM sản phẩm tốt nhất/dòng → KM hóa đơn tốt nhất → voucher → ưu đãi hạng → trần voucher → điểm). Tạo đơn chạy trong 1 transaction: tính giá → sinh mã `HDyyMMdd-0001` → trừ kho (`StockLedger` sale, khóa từng dòng tồn) → ghi đơn/dòng/thanh toán → `VoucherService.record` → `MembershipService.redeem` (điểm) → `applyOrder` nếu đơn hoàn tất. Ngoài admin, mọi người chỉ thấy đơn của cửa hàng mình.

| Method | Path | Quyền | Ghi chú |
|---|---|---|---|
| POST | `/orders/quote` | mọi role | `{ items[{ productId, quantity }], customerId?, voucherCode?, redeemPoints? }` → báo giá: `lines`, `promotions`, `totals { subtotal, productDiscount, orderDiscount, memberDiscount, voucherDiscount, pointsDiscount, total, due }`, `voucherIssue` (voucher lỗi không chặn báo giá), `pointsToEarn`, `maxRedeemPoints`, `stockWarnings` |
| POST | `/orders` | mọi role | Header **bắt buộc** `Idempotency-Key`; `{ items, customerId?, voucherCode?, redeemPoints?, payments[], note?, expectedTotal }` → 201 đơn đầy đủ |
| GET | `/orders` | mọi role | `keyword` (mã đơn, tên/SĐT khách, tên/SKU/barcode SP), `status`, `from`, `to`, `payment`, `cashierId`, `sort=newest\|oldest\|total-desc\|total-asc`, `page`, `pageSize` → `{ items, total, page, pageSize, statusCounts }` |
| GET | `/orders/stats` | manager | `from`, `to` → `{ revenue, orders, avgOrderValue, pending, pendingAmount, cancelled, cancelledAmount, refunded, refundedAmount, byMethod }` |
| GET | `/orders/today` | mọi role | Thẻ POS, so với cùng giờ hôm qua |
| GET | `/orders/lookup?code=` | mọi role | Tìm theo mã (quét barcode trên bill) |
| GET | `/orders/:id` | mọi role | Chi tiết: `items` (kèm `allocatedDiscount`, `netAmount`, `returnedQty`), `payments`, `promotions`, `returns` |
| GET | `/orders/:id/receipt` | mọi role | Dữ liệu bill 80mm |
| POST | `/orders/:id/print` | mọi role | `printCount++`, audit |
| POST | `/orders/:id/confirm-payment` | mọi role | `Idempotency-Key`; `{ paymentId?, reference? }`; hết khoản chờ → `completed` + cộng điểm |
| POST | `/orders/:id/cancel` | mọi role | `Idempotency-Key`; `{ reason }`; quản lý: đơn `pending` hoặc `completed` trong ngày chưa trả hàng; thu ngân: chỉ đơn `pending` của mình trong 30 phút. Hoàn kho, trả lượt voucher, hoàn điểm đã dùng, thu hồi điểm đã cộng |
| POST | `/orders/:id/returns` | manager | `Idempotency-Key`; `{ lines[{ orderLineId, quantity, restock }], reason, refundMethod, refundReference?, note?, approvedBy?, override? }` → 201 phiếu `THyyMMdd-0001` |
| POST | `/orders/:id/refund` | manager | Shortcut: trả toàn bộ phần còn lại, nhập lại kho |
| GET | `/returns` | manager | `keyword` (TH/HD/khách), `from`, `to`, `page`, `pageSize` |
| GET | `/returns/:id` | manager | Chi tiết + dữ liệu in phiếu trả |

- Thanh toán nhiều phương thức: `payments[{ method: cash\|transfer\|card\|ewallet, amount?, tendered?, reference?, confirmed? }]` (mỗi method 1 lần). Non-cash cộng lại ≤ `due` (`PAYMENT_OVERPAID`), tiền mặt bù phần còn lại, `tendered` thiếu → `PAYMENT_INSUFFICIENT` (`details.missing`). `card` xác nhận ngay; `transfer`/`ewallet` chờ xác nhận nếu không gửi `confirmed: true` → đơn `pending` (đã trừ kho, chưa cộng điểm). Điểm dùng ghi thành khoản `points`.
- Giảm giá phân bổ vào từng dòng lúc bán: voucher chỉ vào dòng thuộc phạm vi, KM hóa đơn + ưu đãi hạng chia theo phần còn lại; điểm **không** phân bổ vào dòng (Σ `netAmount` = `total`). Trả hàng: tiền hoàn dòng = `round(netAmount / SL × SL trả)`, lần trả hết nhận phần dư; phần tương ứng điểm đã dùng được cộng lại điểm, phần còn lại hoàn theo `refundMethod`; điểm đã tích thu hồi `floor(pointsEarned × hoàn / total)`; trả hết → `refunded` + trả lượt voucher.
- Cửa hàng có thêm `branchName`, `allowNegativeStock` (mặc định false), `returnDays` (mặc định 7) — sửa qua `PATCH /stores/current`.
- Mã lỗi: `ORDER_NOT_FOUND`, `RETURN_NOT_FOUND` (404); `ORDER_PRODUCT_INVALID`, `PAYMENT_*`, `RETURN_LINE_INVALID`, `IDEMPOTENCY_KEY_REQUIRED` (400); `ORDER_OUT_OF_STOCK` (`details.items[{ productId, available }]`), `ORDER_TOTAL_CHANGED` (`details` = báo giá mới), `ORDER_INVALID_STATUS`, `RETURN_EXPIRED`, `CUSTOMER_POINTS_INSUFFICIENT`, `VOUCHER_*`, `CUSTOMER_BLOCKED` (409).
- Audit: `ORDER_CREATED`, `ORDER_PAYMENT_CONFIRMED`, `ORDER_CANCELLED`, `ORDER_PRINTED`, `ORDER_RETURNED`.
- Seed (`prisma/seed-orders.ts`): ~17 đơn trong 14 ngày qua qua chính service (tiền mặt, chuyển khoản, thẻ, ví, kết hợp, dùng voucher, dùng điểm, 1 đơn chờ chuyển khoản, 1 đơn hủy, 1 đơn trả một phần), sau đó lùi ngày.

## Endpoint Cửa hàng

| Method | Path | Ghi chú |
|---|---|---|
| GET | `/stores/current` | Mọi vai trò: `{ id, code, name, address, phone, taxCode, receiptFooter }` (dùng cho bill) |
| PATCH | `/stores/current` | Chỉ `admin`; audit `STORE_UPDATED` |

## Luồng cookie

| Cookie | Nội dung | Thuộc tính |
|---|---|---|
| `fs_at` | Access JWT (HS256, 15 phút, claim `sub role storeId sid iat exp`) | `HttpOnly; Secure; SameSite=Lax; Path=/api; Max-Age=900` |
| `fs_rt` | Refresh token ngẫu nhiên 256-bit (DB chỉ lưu SHA-256) | `HttpOnly; Secure; SameSite=Strict; Path=/api/auth`; có `Max-Age` khi remember, ngược lại là session cookie |
| `fs_csrf` | CSRF token ngẫu nhiên | Không HttpOnly; `Secure; SameSite=Lax; Path=/` |

`Secure` chỉ được bỏ khi `NODE_ENV=development`.

1. **Đăng nhập**: kiểm tra `Origin` thuộc `CORS_ORIGINS` → tìm user theo username/SĐT → luôn chạy argon2id verify (dùng hash giả nếu không có user) → tạo `Session` (`familyId` mới) → set 3 cookie.
2. **Gọi API**: trình duyệt tự gửi `fs_at`. Guard xác minh JWT rồi tra trạng thái session qua cache 15 giây: từ chối nếu `sid` đã thu hồi/hết hạn, user không còn `active`, hoặc token phát hành trước `passwordChangedAt`.
3. **Access hết hạn (401)**: frontend gọi `POST /auth/refresh` (một lần, có khóa). Server thu hồi refresh token cũ, cấp token mới cùng `familyId`, set lại cả 3 cookie.
4. **Phát hiện dùng lại**: nếu một refresh token đã bị xoay được gửi lại → thu hồi toàn bộ family, ghi `TOKEN_REUSE_DETECTED`, trả `401 AUTH_REFRESH_REUSED`. Hai lần refresh đồng thời bằng cùng token cũng bị coi là dùng lại, nên frontend phải khóa refresh (kể cả giữa các tab, ví dụ bằng `BroadcastChannel` hoặc `navigator.locks`).
5. **Đổi/reset mật khẩu**: cập nhật `passwordChangedAt`, thu hồi mọi session. Đổi mật khẩu cấp ngay phiên mới cho thiết bị đang thao tác; reset mật khẩu thì người dùng đăng nhập lại.

## CSRF

Double-submit cookie: mọi request `POST/PUT/PATCH/DELETE` phải có header `X-CSRF-Token` bằng giá trị cookie `fs_csrf` (so sánh timing-safe), nếu không trả `403 CSRF_INVALID`. Nếu request có header `Origin` không thuộc allowlist và cũng không cùng origin với chính API (so `Origin` với `Host`) thì trả `403 ORIGIN_NOT_ALLOWED`. Nhờ vậy Swagger tại `/api/docs` gọi được API.

`/auth/login`, `/auth/forgot-password`, `/auth/reset-password` miễn CSRF (chưa có cookie) nhưng **bắt buộc** có `Origin` (hoặc `Referer`) nằm trong allowlist.

## Chống dò mật khẩu

- Theo tài khoản: sai 5 lần liên tiếp → khóa 30 giây; mỗi lần khóa tiếp theo gấp đôi (60, 120… tối đa 15 phút). Trả `423 AUTH_ACCOUNT_LOCKED` với `retryAfter` (giây) và header `Retry-After`. Đăng nhập thành công reset bộ đếm.
- Theo IP: `/auth/login` 10 req/phút; `forgot-password` và `reset-password` 5 req/15 phút; các route khác 300 req/phút. Vượt ngưỡng trả `429 RATE_LIMITED` kèm `Retry-After`.
- Rate-limit đang lưu trong bộ nhớ của từng instance. Khi chạy nhiều instance cần chuyển storage của `@nestjs/throttler` sang Redis (và bổ sung service Redis vào `docker-compose.yml`).
- OTP: 6 số, lưu HMAC-SHA256, hết hạn sau 5 phút, tối đa 5 lần nhập, dùng một lần, gửi lại tối thiểu sau 60 giây. Ở dev OTP được in ra log; production cần nối nhà cung cấp SMS trong `SmsService`.

## Định dạng lỗi

```json
{ "statusCode": 401, "code": "AUTH_INVALID_CREDENTIALS", "message": "Tên đăng nhập hoặc mật khẩu không đúng" }
```

| Code | HTTP | Khi nào |
|---|---|---|
| `VALIDATION_ERROR` | 400 | Body không hợp lệ (`details` liệt kê từng trường) |
| `AUTH_INVALID_CREDENTIALS` | 401 | Sai tài khoản hoặc mật khẩu (cùng một thông báo) |
| `AUTH_UNAUTHENTICATED` | 401 | Thiếu/hỏng/hết hạn access token → frontend nên gọi refresh |
| `AUTH_SESSION_EXPIRED` | 401 | Phiên đã bị thu hồi/hết hạn → về trang đăng nhập |
| `AUTH_REFRESH_REUSED` | 401 | Phát hiện dùng lại refresh token |
| `AUTH_ACCOUNT_DISABLED` | 403 | Tài khoản `locked`/`disabled` |
| `AUTH_FORBIDDEN` | 403 | Không đủ vai trò |
| `CSRF_INVALID` | 403 | Thiếu/sai CSRF token |
| `ORIGIN_NOT_ALLOWED` | 403 | Origin không thuộc allowlist |
| `SESSION_NOT_FOUND` | 404 | Thu hồi session không tồn tại |
| `AUTH_ACCOUNT_LOCKED` | 423 | Tạm khóa do sai nhiều lần |
| `AUTH_INVALID_PASSWORD` / `AUTH_PASSWORD_REUSED` / `AUTH_PASSWORD_REQUIRED` / `OTP_INVALID` | 400 | Đổi/reset mật khẩu, đổi SĐT |
| `PHONE_TAKEN` | 409 | SĐT đã thuộc tài khoản khác |
| `RATE_LIMITED` | 429 | Vượt giới hạn tần suất |

## Audit log

Bảng `audit_logs` ghi: `LOGIN_SUCCESS`, `LOGIN_FAILED`, `LOGIN_LOCKED`, `LOGOUT`, `LOGOUT_ALL`, `TOKEN_REUSE_DETECTED`, `SESSION_REVOKED`, `PASSWORD_CHANGED`, `PASSWORD_RESET_REQUESTED`, `PASSWORD_RESET_FAILED`, `PASSWORD_RESET`, `PROFILE_UPDATED`, `CATEGORY_*`, `UNIT_*`, `PRODUCT_*`, `STOCK_ADJUSTED`, `IMAGE_UPLOADED` kèm IP và User-Agent. Không lưu mật khẩu, token hay OTP thô ở bất kỳ đâu; log pino chỉ ghi method/url/status và che các header nhạy cảm.

## Triển khai

- Production: frontend `app.fosales.vn`, API `api.fosales.vn` (cùng site nên `SameSite=Lax/Strict` hoạt động). Có thể bỏ `COOKIE_DOMAIN` hoặc để trống, `CORS_ORIGINS=https://app.fosales.vn`.
- Đặt `TRUST_PROXY` theo hạ tầng (ví dụ `1` nếu sau một reverse proxy/load balancer).
- Docker: `docker build -t fosales-api .` (cần `package-lock.json`). Container chạy bằng user `node`, tự chạy `prisma migrate deploy` trước khi khởi động.
- HSTS chỉ bật khi `NODE_ENV=production`.

## Thay đổi cần làm ở frontend

- `vite.config.ts`: `server.proxy = { '/api': { target: 'http://localhost:3000', changeOrigin: true } }` và giữ `http://localhost:5173` trong `CORS_ORIGINS`.
- `lib/http.ts`: `credentials: 'include'`; thêm header `X-CSRF-Token` (đọc cookie `fs_csrf`) cho request thay đổi dữ liệu; bỏ đọc `fosales_token`; khi nhận `401 AUTH_UNAUTHENTICATED` thì gọi `/auth/refresh` một lần (có khóa) rồi thử lại, refresh lỗi thì chuyển về `/login`.
- `auth.service.ts`: `login` nhận `{ user, expiresAt, csrfToken }`; thêm `me()`.
- `authStore`: chỉ lưu `user`/`expiresAt`; khi mở app gọi `/auth/me` để khôi phục phiên.
# fosales-be
