import { planFeatures } from '../../common/plan-access';
import { IsOptional } from 'class-validator';
import { checkoutMethods } from '../payments/plan-methods';
import { Transform } from 'class-transformer';
import {
  IsArray,
  ArrayNotEmpty,
  ArrayUnique,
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
  @ValidateIf((_, v) => v !== undefined)
  @IsArray()
  @ArrayUnique()
  @IsIn(planFeatures, { each: true })
  disabledFeatures?: string[];
  @IsOptional() @IsInt() @Min(0) @Max(2147483647) storeLimit?: number | null;
  @IsOptional() @IsInt() @Min(0) @Max(2147483647) staffLimit?: number | null;
  @IsOptional() @IsInt() @Min(0) @Max(2147483647) productLimit?: number | null;
  @IsOptional() @IsInt() @Min(0) @Max(2147483647) monthlyOrderLimit?: number | null;
  @ValidateIf((_, value) => value !== undefined)
  @IsArray()
  @ArrayNotEmpty()
  @ArrayUnique()
  @IsIn(checkoutMethods, { each: true })
  paymentMethods?: string[];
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

  @ValidateIf((o) => o.username !== undefined || o.password !== undefined)
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @IsNotEmpty()
  @MaxLength(64)
  username?: string;
  @ValidateIf((o) => o.username !== undefined || o.phone !== undefined || o.password !== undefined)
  @Matches(/^0\d{9}$/)
  phone?: string;
  @ValidateIf((o) => o.username !== undefined || o.password !== undefined)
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
