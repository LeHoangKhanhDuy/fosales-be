import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsString,
  IsUUID,
  Length,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateNested,
  IsDefined,
  ValidateIf,
} from 'class-validator';
import { TrimName } from '../catalog/dto/shared';
import { OrderItemDto } from '../orders/dto/order.dto';

export class RateDto {
  @IsInt() @Min(0) @Max(1000000) price!: number;
  @IsInt() @Min(0) @Max(1000000) freeMeters!: number;
}
export class DriverDto {
  @TrimName() @IsString() @Length(1, 100) name!: string;
  @Matches(/^0[0-9]{9}$/, { message: 'Số điện thoại gồm 10 số, bắt đầu bằng 0' }) phone!: string;
  @TrimName() @IsString() @MaxLength(24) plate!: string;
  @IsBoolean() active!: boolean;
}
export class AddressDto {
  @TrimName() @IsString() @Length(5, 255) address!: string;
}
class ProofDto {
  @IsInt() @Min(0) @Max(5000000) meters!: number;
  @IsInt() expires!: number;
  @IsString() @Length(64, 64) signature!: string;
}
export class DraftDto {
  @IsUUID() id!: string;
  @IsInt() @Min(0) version!: number;
  @TrimName() @IsString() @MaxLength(100) name!: string;
  @Matches(/^[0-9]{0,10}$/) phone!: string;
  @TrimName() @IsString() @MaxLength(255) address!: string;
  @TrimName() @IsString() @MaxLength(400) note!: string;
  @IsIn(['phone', 'facebook', 'zalo', 'other']) channel!: string;
  @IsIn(['cash', 'transfer']) payment!: 'cash' | 'transfer';
  @ValidateIf((_, v) => v !== null) @IsUUID() driverId!: string | null;
  @IsArray()
  @ArrayUnique((item: OrderItemDto) => item?.productId, {
    message: 'Sản phẩm trùng trong đơn giao',
  })
  @ArrayMaxSize(200)
  @ValidateNested({ each: true })
  @Type(() => OrderItemDto)
  items!: OrderItemDto[];
}
export class DispatchDto extends DraftDto {
  @IsInt() @Min(0) @Max(2000000000) expectedTotal!: number;
  @IsDefined() @ValidateNested() @Type(() => ProofDto) proof!: ProofDto;
}
export class ListDto {
  @Type(() => Number) @IsInt() @Min(1) @Max(1000000) page = 1;
  @IsString() @MaxLength(100) keyword = '';
  @IsIn(['', 'draft', 'assigned', 'delivering', 'completed', 'cancelled']) status = '';
}
export class TransitionDto {
  @IsIn(['delivering', 'completed', 'cancelled']) status!: 'delivering' | 'completed' | 'cancelled';
}
