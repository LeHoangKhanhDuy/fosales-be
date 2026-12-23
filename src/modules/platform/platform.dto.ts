import { Transform } from 'class-transformer';
import {
  IsNotEmpty,
  IsString,
  IsBoolean,
  IsDateString,
  IsEmail,
  IsIn,
  IsUUID,
  Length,
  Matches,
  MaxLength,
  ValidateIf,
} from 'class-validator';
import { TrimName } from '../catalog/dto/shared';

export class CompanyDto {
  @ValidateIf((_, value) => value !== undefined)
  @IsBoolean()
  removeLogo?: boolean;
  @TrimName() @Length(2, 150) name!: string;
  @TrimName() @IsEmail() @MaxLength(254) email!: string;
  @IsIn(['Dùng thử', 'Cơ bản', 'Nâng cao', 'Doanh nghiệp']) plan!: string;
  @Matches(/^\d{4}-\d{2}-\d{2}$/) @IsDateString({ strict: true }) expires!: string;
  @IsBoolean() active!: boolean;
}

export class BranchDto {
  @IsUUID() companyId!: string;
  @TrimName() @Length(2, 150) name!: string;
  @TrimName() @Length(1, 64) code!: string;
  @TrimName() @Length(1, 255) address!: string;
  @IsBoolean() active!: boolean;
}

export class NewBranchDto extends BranchDto {
  @ValidateIf((o) => o.username !== undefined || o.phone !== undefined || o.password !== undefined)
  @Transform(({ value }) => typeof value === 'string' ? value.trim() : value)
  @IsString()
  @IsNotEmpty()
  @MaxLength(64)
  username?: string;
  @ValidateIf((o) => o.username !== undefined || o.phone !== undefined || o.password !== undefined)
  @Matches(/^0\d{9}$/)
  phone?: string;
  @ValidateIf((o) => o.username !== undefined || o.phone !== undefined || o.password !== undefined)
  @IsString()
  @IsNotEmpty()
  @MaxLength(128)
  password?: string;
}
