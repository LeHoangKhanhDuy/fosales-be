import { ApiProperty, ApiPropertyOptional, OmitType, PartialType } from '@nestjs/swagger';
import { IsIn, IsUUID, Length, Matches, ValidateIf } from 'class-validator';
import { STRONG_PASSWORD, STRONG_PASSWORD_MESSAGE } from '../../auth/dto/auth.dto';
import { TrimName } from '../../catalog/dto/shared';

export class StoreIdentityDto {
  @ApiProperty()
  @TrimName()
  @Length(1, 64)
  code!: string;

  @ApiProperty()
  @TrimName()
  @Length(2, 150)
  name!: string;
}

export class StaffCreateDto {
  @ApiProperty()

  @TrimName()
  @Length(2, 100)
  name!: string;

  @ApiProperty()

  @Matches(/^0\d{9}$/, { message: 'Số điện thoại phải gồm 10 chữ số, bắt đầu bằng 0' })
  phone!: string;

  @ApiProperty({ enum: ['manager', 'cashier'] })

  @IsIn(['manager', 'cashier'])
  role!: 'manager' | 'cashier';

  @ApiProperty({ writeOnly: true })
  @Matches(STRONG_PASSWORD, { message: STRONG_PASSWORD_MESSAGE })
  password!: string;
}

export class StaffUpdateDto extends PartialType(OmitType(StaffCreateDto, ['password'] as const), { skipNullProperties: false }) {
  @ApiPropertyOptional({ format: 'uuid' })
  @ValidateIf((_, value) => value !== undefined)

  @IsUUID()
  storeId?: string;
}
