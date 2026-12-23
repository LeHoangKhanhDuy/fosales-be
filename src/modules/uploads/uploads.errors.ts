import { AppException } from '../../common/app-exception';

export const UploadErrors = {
  missingFile: () => new AppException(400, 'IMAGE_REQUIRED', 'Vui lòng chọn ảnh để tải lên'),
  invalidImage: () =>
    new AppException(400, 'IMAGE_INVALID', 'Chỉ hỗ trợ ảnh PNG, JPEG, WebP hoặc GIF hợp lệ'),
  tooLarge: () => new AppException(413, 'IMAGE_TOO_LARGE', 'Ảnh tối đa 5MB'),
};
