import { IsOptional, IsUUID, IsString, Matches, MaxLength } from 'class-validator';

export class PaymentScopeDto {
  @IsOptional()
  @IsUUID()
  storeId?: string;
}

export class PaymentSettingsDto {
  @Matches(/^[0-9]{6}$/)
  bin!: string;

  @Matches(/^[0-9]{4,19}$/)
  account!: string;

  @Matches(/\S/)
  @MaxLength(80)
  holder!: string;

  @IsString()
  @MaxLength(100)
  greeting!: string;

  @Matches(/^(?:\/api\/uploads\/files\/[a-zA-Z0-9_-]+\.webp)?$/)
  background!: string;
}
