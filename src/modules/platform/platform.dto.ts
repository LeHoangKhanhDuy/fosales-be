import { Transform } from 'class-transformer';
import {
  IsNotEmpty,
  IsString,
  IsBoolean,
  IsDateString,
  IsEmail,
  IsIn,
  IsInt,
  Min,
  Max,
  IsUUID,
  Length,
  Matches,
  MaxLength,
  ValidateIf,
} from 'class-validator';
import { TrimName } from '../catalog/dto/shared';

export class PlanDto {
  @TrimName() @Length(1, 40) name!: string;
  @IsInt() @Min(0) @Max(2147483647) price!: number;
  @IsIn(['free', 'monthly', 'yearly']) billingCycle!: 'free' | 'monthly' | 'yearly';
  @IsBoolean() active!: boolean;
}

export class SubscriptionDto {
  @Matches(/^\d{4}-\d{2}-\d{2}$/) @IsDateString({ strict: true }) startDate!: string;
  @TrimName() @Length(1, 40) plan!: string;
  @Matches(/^\d{4}-\d{2}-\d{2}$/) @IsDateString({ strict: true }) expires!: string;
}

export class CompanyUpdateDto {
  @ValidateIf((_, value) => value !== undefined)
  @IsString()
  @Matches(/\S/)
  @MaxLength(128)
  newPassword?: string;

  @ValidateIf((o) => o.username !== undefined || o.phone !== undefined || o.password !== undefined)
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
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
  @ValidateIf((_, v) => v !== undefined)
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  @IsDateString({ strict: true })
  startDate?: string;
  @ValidateIf((_, v) => v !== undefined)
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  @IsDateString({ strict: true })
  expires?: string;
  @ValidateIf((_, value) => value !== undefined)
  @IsBoolean()
  removeLogo?: boolean;
  @TrimName() @Length(2, 150) name!: string;
  @TrimName() @IsEmail() @MaxLength(254) email!: string;
  @IsBoolean() active!: boolean;
}

export class CompanyDto extends CompanyUpdateDto {
  @TrimName() @Length(1, 40) plan!: string;
}

export class BranchDto {
  @IsUUID() companyId!: string;
  @TrimName() @Length(2, 150) name!: string;
  @TrimName() @Length(1, 64) code!: string;
  @TrimName() @Length(1, 255) address!: string;
  @IsBoolean() active!: boolean;
}
