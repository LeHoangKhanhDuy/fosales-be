import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsISO8601, IsOptional, IsUUID, Matches } from 'class-validator';

const REVENUE_PERIODS = ['day', 'month', 'quarter', 'year'] as const;

export class RevenueQueryDto {
  @ApiPropertyOptional({ enum: REVENUE_PERIODS, default: 'day' })
  @IsIn(REVENUE_PERIODS)
  period: (typeof REVENUE_PERIODS)[number] = 'day';

  @ApiPropertyOptional({
    example: '2026-12-02',
    description: 'Ngày trong kỳ, mặc định hôm nay theo giờ Việt Nam',
  })
  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  @IsISO8601({ strict: true })
  date?: string;
}

export class RevenueReportQuery extends RevenueQueryDto {
  @ApiPropertyOptional()
  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  @IsISO8601({ strict: true })
  endDate?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  storeId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsIn(['pos', 'online', 'delivery'])
  channel?: string;
}
