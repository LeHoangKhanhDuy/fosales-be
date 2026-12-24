import { ApiProperty, PartialType } from '@nestjs/swagger';
import {
  ArrayMaxSize,
  ArrayMinSize,
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsInt,
  IsUUID,
  Max,
  Min,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';

class SupplyTerms {
  @ApiProperty()
  @IsInt()
  @Min(0)
  @Max(1000000000)
  unitCost!: number;
  @ApiProperty()
  @IsInt()
  @Min(1)
  @Max(1000)
  packSize!: number;
  @ApiProperty()
  @IsInt()
  @Min(1)
  @Max(1000000)
  minOrderQty!: number;
  @ApiProperty()
  @IsBoolean()
  isPreferred!: boolean;
  @ApiProperty()
  @IsBoolean()
  isActive!: boolean;
}
class SupplyItem extends SupplyTerms {
  @ApiProperty()
  @IsUUID()
  productId!: string;
}
export class LinkProductsDto {
  @ApiProperty({ type: [SupplyItem] })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(500)
  @ArrayUnique((item: SupplyItem) => item?.productId)
  @ValidateNested({ each: true })
  @Type(() => SupplyItem)
  items!: SupplyItem[];
}
export class UpdateSupplyDto extends PartialType(SupplyTerms, { skipNullProperties: false }) {}
