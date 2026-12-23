import {
  IsObject,
  IsInt,
  IsString,
  Min,
  Max,
  MaxLength,
  Matches,
  IsOptional,
  IsUUID,
  IsDateString,
  IsIn,
} from 'class-validator';

export class OpenShift {
  @IsString() @Matches(/\S/) @MaxLength(40) register!: string;
}
export class Version {
  @IsInt() @Min(1) version!: number;
}
export class CashEntry extends Version {
  @IsInt() @Min(-2147483647) @Max(2147483647) amount!: number;
  @IsString() @Matches(/\S/) @MaxLength(200) reason!: string;
}
export class CashBreakdown extends Version {
  @IsObject() counts!: Record<string, number>;
}
export class CountCash extends CashBreakdown {
  @IsString() @MaxLength(500) note!: string;
}
export class ShiftFilter {
  @IsOptional() @IsUUID() cashierId?: string;
  @IsOptional() @Matches(/^\d{4}-\d{2}-\d{2}$/) @IsDateString({ strict: true }) date?: string;
  @IsOptional() @IsIn(['open', 'closed', 'pending']) status?: string;
  @IsOptional() @IsUUID() cursor?: string;
}
