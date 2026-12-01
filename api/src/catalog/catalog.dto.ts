import { ApiProperty, ApiPropertyOptional, PartialType } from '@nestjs/swagger'
import { IsBoolean, IsEmail, IsIn, IsInt, IsOptional, Max, Min } from 'class-validator'
import { ImageRef, Money, Slug, Text, TextList } from '../common/fields.js'
import type { Ebook, StoreSettings } from '../generated/prisma/client.js'
import { isEbookAvailable } from './availability.js'

/** Mesmas categorias de `src/lib/content.ts` do app. */
export const EBOOK_CATEGORIES = ['Receitas', 'Fitness', 'Bem-estar']

export class EbookDto {
  @ApiProperty({ format: 'uuid' }) id: string
  @ApiProperty() slug: string
  @ApiProperty() title: string
  @ApiProperty() subtitle: string
  @ApiProperty({ enum: EBOOK_CATEGORIES }) category: string
  @ApiProperty() image: string
  @ApiProperty({ example: 49.9 }) price: number
  @ApiProperty({ type: Number, nullable: true }) oldPrice: number | null
  @ApiProperty() pages: number
  @ApiProperty({ type: Number, nullable: true }) recipes: number | null
  @ApiProperty({ type: String, nullable: true }) badge: string | null
  @ApiProperty() description: string
  @ApiProperty({ type: [String] }) includes: string[]
  @ApiProperty({ type: [String] }) forWho: string[]
  @ApiProperty({ description: 'Ativo e com PDF disponível para compra.' }) available: boolean
}

export class StoreSettingsDto {
  @ApiProperty() bundleTitle: string
  @ApiProperty() bundleDescription: string
  @ApiProperty() bundlePrice: number
  @ApiProperty() bundleActive: boolean
  @ApiProperty({ description: 'Kit ativo, com preço válido e PDF em todos os e-books ativos.' }) bundleAvailable: boolean
  @ApiProperty() supportEmail: string
}

export class CatalogDto {
  @ApiProperty({ type: [EbookDto] }) ebooks: EbookDto[]
  @ApiProperty({ type: StoreSettingsDto }) settings: StoreSettingsDto
}

export class AdminEbookDto extends EbookDto {
  @ApiProperty({ description: 'À venda. Só é aceito com PDF enviado.' }) active: boolean
  @ApiProperty() sortOrder: number
  @ApiProperty() hasPdf: boolean
  @ApiProperty() createdAt: Date
  @ApiProperty() updatedAt: Date
}

export class CreateEbookInput {
  @Slug() slug: string
  @Text(200) title: string
  @Text(300) subtitle: string
  @ApiProperty({ enum: EBOOK_CATEGORIES }) @IsIn(EBOOK_CATEGORIES) category: string
  @ImageRef() image: string
  @Money() price: number
  @IsOptional() @Money() @ApiPropertyOptional({ type: Number, nullable: true }) oldPrice?: number | null
  @ApiProperty({ minimum: 1 }) @IsInt() @Min(1) @Max(5_000) pages: number
  @ApiPropertyOptional({ type: Number, nullable: true }) @IsOptional() @IsInt() @Min(0) @Max(5_000) recipes?: number | null
  @IsOptional() @Text(40) @ApiPropertyOptional({ type: String, nullable: true }) badge?: string | null
  @Text(20_000) description: string
  @TextList() includes: string[]
  @TextList() forWho: string[]
  @ApiPropertyOptional({ default: 0 }) @IsOptional() @IsInt() @Min(-10_000) @Max(10_000) sortOrder?: number
}

export class UpdateEbookInput extends PartialType(CreateEbookInput) {
  @ApiPropertyOptional({ description: 'Colocar à venda exige PDF enviado.' }) @IsOptional() @IsBoolean() active?: boolean
}

export class UpdateSettingsInput {
  @ApiPropertyOptional() @IsOptional() @Text(200) bundleTitle?: string
  @ApiPropertyOptional() @IsOptional() @Text(2_000, 0) bundleDescription?: string
  @ApiPropertyOptional() @IsOptional() @Money(0) bundlePrice?: number
  @ApiPropertyOptional({ description: 'Ligar exige preço maior que zero.' }) @IsOptional() @IsBoolean() bundleActive?: boolean
  @ApiPropertyOptional() @IsOptional() @IsEmail() supportEmail?: string
}

export const toEbookDto = (e: Ebook): EbookDto => ({
  id: e.id,
  slug: e.slug,
  title: e.title,
  subtitle: e.subtitle,
  category: e.category,
  image: e.image,
  price: Number(e.price),
  oldPrice: e.oldPrice === null ? null : Number(e.oldPrice),
  pages: e.pages,
  recipes: e.recipes,
  badge: e.badge,
  description: e.description,
  includes: e.includes,
  forWho: e.forWho,
  available: isEbookAvailable(e),
})

export const toAdminEbookDto = (e: Ebook): AdminEbookDto => ({
  ...toEbookDto(e),
  active: e.active,
  sortOrder: e.sortOrder,
  hasPdf: e.pdfPath !== null,
  createdAt: e.createdAt,
  updatedAt: e.updatedAt,
})

export const toSettingsDto = (s: StoreSettings, bundleAvailable: boolean): StoreSettingsDto => ({
  bundleTitle: s.bundleTitle,
  bundleDescription: s.bundleDescription,
  bundlePrice: Number(s.bundlePrice),
  bundleActive: s.bundleActive,
  bundleAvailable,
  supportEmail: s.supportEmail,
})
