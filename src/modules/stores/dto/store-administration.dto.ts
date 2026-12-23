import { Transform, Type } from 'class-transformer';
import { ApiProperty, ApiPropertyOptional, OmitType, PartialType } from '@nestjs/swagger';
import {
  IsIn,
  IsUUID,
  Length,
  Matches,
  ValidateIf,
  ValidateNested,
  IsObject,
} from 'class-validator';
import { STRONG_PASSWORD, STRONG_PASSWORD_MESSAGE } from '../../auth/dto/auth.dto';
import { TrimName } from '../../catalog/dto/shared';

export class StoreIdentityDto {
  @TrimName()
  @Length(1, 255)
  address!: string;

  @ApiProperty()
  @TrimName()
  @Length(1, 64)
  code!: string;

  @ApiProperty()
  @TrimName()
  @Length(2, 150)
  name!: string;
}

export class CreateStoreDto extends StoreIdentityDto {
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @Length(1, 64, { message: 'Tên đăng nhập phải có từ 1 đến 64 ký tự' })
  @Matches(/^[^\r\n\x00]+$/, { message: 'Tên đăng nhập không hợp lệ' })
  username!: string;
  @Matches(/^0\d{9}$/, { message: 'Số điện thoại phải gồm 10 chữ số, bắt đầu bằng 0' })
  phone!: string;
  @ApiProperty({ writeOnly: true })
  @Length(1, 128, { message: 'Mật khẩu phải có từ 1 đến 128 ký tự' })
  @Matches(/^[^\r\n\x00]*[^\s\x00][^\r\n\x00]*$/, {
    message: 'Mật khẩu không được để trống hoặc chỉ chứa khoảng trắng',
  })
  password!: string;
}

export class StaffCreateDto {
  @ApiProperty()
  @TrimName()
  @Length(2, 100)
  name!: string;

  @ApiProperty()
  @Matches(/^0\d{9}$/, { message: 'Số điện thoại phải gồm 10 chữ số, bắt đầu bằng 0' })
  phone!: string;

  @ApiProperty({ enum: ['cashier'] })
  @IsIn(['cashier'])
  role!: 'cashier';

  @ApiProperty({ writeOnly: true })
  @Matches(STRONG_PASSWORD, { message: STRONG_PASSWORD_MESSAGE })
  password!: string;
}

export class StaffUpdateDto extends PartialType(
  OmitType(StaffCreateDto, ['password', 'role'] as const),
  {
    skipNullProperties: false,
  },
) {
  @ValidateIf((_, value) => value !== undefined)
  @Length(1, 128)
  @Matches(/\S/)
  newPassword?: string;

  @ApiPropertyOptional({ format: 'uuid' })
  @ValidateIf((_, value) => value !== undefined)
  @IsUUID()
  storeId?: string;
}

class ManagerEditDto {
  @IsUUID() id!: string;
  @TrimName() @Length(2, 150) name!: string;
  @Matches(/^0\d{9}$/) phone!: string;
  @ValidateIf((_, value) => value !== undefined)
  @Length(1, 128)
  @Matches(/\S/)
  newPassword?: string;
}

export class EditStoreDto extends StoreIdentityDto {
  @ValidateIf((_, value) => value !== undefined)
  @IsObject()
  @ValidateNested()
  @Type(() => ManagerEditDto)
  manager?: ManagerEditDto;
}
