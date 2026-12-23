import { IsIn, IsOptional } from 'class-validator';

export class ConvertInput {
  @IsIn(['pdf', 'jpeg', 'jpg', 'png', 'webp'])
  targetFormat!: string;

  @IsOptional()
  @IsIn(['free', 'paid'])
  mode?: string;
}
