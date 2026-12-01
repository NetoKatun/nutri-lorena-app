import { BadRequestException, Body, ConflictException, Controller, Delete, Get, HttpCode, Injectable, Module, NotFoundException, Param, Patch, Post, Put, UploadedFile, UseInterceptors } from '@nestjs/common'
import { FileInterceptor } from '@nestjs/platform-express'
import { ApiBody, ApiConflictResponse, ApiConsumes, ApiCreatedResponse, ApiNoContentResponse, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger'
import { Public, Roles } from '../auth/decorators.js'
import { uuidParam } from '../common/validation.js'
import { PrismaService } from '../prisma/prisma.module.js'
import { StorageService } from '../storage/storage.service.js'
import { isBundleAvailable } from './availability.js'
import { AdminEbookDto, CatalogDto, CreateEbookInput, StoreSettingsDto, toAdminEbookDto, toEbookDto, toSettingsDto, UpdateEbookInput, UpdateSettingsInput } from './catalog.dto.js'

const MAX_PDF = 60 * 1024 * 1024
const ORDER = [{ sortOrder: 'asc' as const }, { createdAt: 'asc' as const }]

@Injectable()
export class CatalogService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: StorageService,
  ) {}

  async getCatalog(): Promise<CatalogDto> {
    const [ebooks, storeSettings] = await Promise.all([
      this.prisma.ebook.findMany({ where: { active: true }, orderBy: ORDER }),
      this.prisma.storeSettings.findUniqueOrThrow({ where: { id: 1 } }),
    ])
    return {
      ebooks: ebooks.map(toEbookDto),
      settings: toSettingsDto(storeSettings, isBundleAvailable(storeSettings, ebooks)),
    }
  }

  async getSettings() {
    const [storeSettings, ebooks] = await Promise.all([
      this.prisma.storeSettings.findUniqueOrThrow({ where: { id: 1 } }),
      this.prisma.ebook.findMany({ where: { active: true }, select: { active: true, pdfPath: true } }),
    ])
    return toSettingsDto(storeSettings, isBundleAvailable(storeSettings, ebooks))
  }

  async updateSettings(input: UpdateSettingsInput) {
    const current = await this.getSettings()
    const active = input.bundleActive ?? current.bundleActive
    const price = input.bundlePrice ?? current.bundlePrice
    if (active && price <= 0) throw new BadRequestException('Defina o preço do kit antes de colocá-lo à venda.')
    await this.prisma.storeSettings.update({ where: { id: 1 }, data: input })
    return this.getSettings()
  }

  async listAll() {
    return (await this.prisma.ebook.findMany({ orderBy: ORDER })).map(toAdminEbookDto)
  }

  async create(data: CreateEbookInput) {
    return toAdminEbookDto(await this.prisma.ebook.create({ data }))
  }

  async update(id: string, data: UpdateEbookInput) {
    const ebook = await this.find(id)
    if (data.active && !ebook.pdfPath) throw new ConflictException('Envie o PDF antes de colocar o e-book à venda.')
    return toAdminEbookDto(await this.prisma.ebook.update({ where: { id }, data }))
  }

  /** Troca o PDF. Quem já comprou passa a baixar a versão nova. */
  async replacePdf(id: string, file: Buffer) {
    const previous = (await this.find(id)).pdfPath
    const pdfPath = await this.storage.savePdf(file)
    const updated = await this.prisma.ebook.update({ where: { id }, data: { pdfPath } })
    if (previous) await this.storage.removePdf(previous)
    return toAdminEbookDto(updated)
  }

  /** Só exclui e-book nunca vendido (o banco impede o contrário: 409). */
  async remove(id: string) {
    const { pdfPath } = await this.prisma.ebook.delete({ where: { id } })
    if (pdfPath) await this.storage.removePdf(pdfPath)
  }

  private async find(id: string) {
    const ebook = await this.prisma.ebook.findUnique({ where: { id } })
    if (!ebook) throw new NotFoundException('E-book não encontrado.')
    return ebook
  }
}

@ApiTags('Loja')
@Controller('catalog')
export class CatalogController {
  constructor(private readonly catalog: CatalogService) {}

  @Get()
  @Public()
  @ApiOperation({ summary: 'E-books à venda e configurações da loja' })
  @ApiOkResponse({ type: CatalogDto })
  get() {
    return this.catalog.getCatalog()
  }
}

@ApiTags('Admin · Loja')
@Roles('admin')
@Controller('admin')
export class AdminCatalogController {
  constructor(private readonly catalog: CatalogService) {}

  @Get('ebooks')
  @ApiOperation({ summary: 'Listar todos os e-books' })
  @ApiOkResponse({ type: [AdminEbookDto] })
  list() {
    return this.catalog.listAll()
  }

  @Post('ebooks')
  @ApiOperation({ summary: 'Criar e-book', description: 'Nasce fora de venda. Envie o PDF e depois ative.' })
  @ApiCreatedResponse({ type: AdminEbookDto })
  create(@Body() input: CreateEbookInput) {
    return this.catalog.create(input)
  }

  @Patch('ebooks/:id')
  @ApiOperation({ summary: 'Editar e-book' })
  @ApiOkResponse({ type: AdminEbookDto })
  @ApiConflictResponse({ description: 'Slug em uso ou tentativa de ativar sem PDF.' })
  update(@Param('id', uuidParam()) id: string, @Body() input: UpdateEbookInput) {
    return this.catalog.update(id, input)
  }

  @Put('ebooks/:id/pdf')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: MAX_PDF, files: 1 } }))
  @ApiOperation({ summary: 'Enviar ou trocar o PDF', description: 'Até 60 MB. Quem já comprou passa a baixar a versão nova.' })
  @ApiConsumes('multipart/form-data')
  @ApiBody({ schema: { type: 'object', required: ['file'], properties: { file: { type: 'string', format: 'binary' } } } })
  @ApiOkResponse({ type: AdminEbookDto })
  uploadPdf(@Param('id', uuidParam()) id: string, @UploadedFile() file?: Express.Multer.File) {
    if (!file) throw new BadRequestException('Envie o arquivo no campo "file".')
    return this.catalog.replacePdf(id, file.buffer)
  }

  @Delete('ebooks/:id')
  @HttpCode(204)
  @ApiOperation({ summary: 'Excluir e-book nunca vendido' })
  @ApiNoContentResponse()
  @ApiConflictResponse({ description: 'Já existe pedido com este e-book; desative-o em vez de excluir.' })
  remove(@Param('id', uuidParam()) id: string) {
    return this.catalog.remove(id)
  }

  @Get('settings')
  @ApiOperation({ summary: 'Configurações da loja' })
  @ApiOkResponse({ type: StoreSettingsDto })
  settings() {
    return this.catalog.getSettings()
  }

  @Patch('settings')
  @ApiOperation({ summary: 'Editar configurações da loja' })
  @ApiOkResponse({ type: StoreSettingsDto })
  updateSettings(@Body() input: UpdateSettingsInput) {
    return this.catalog.updateSettings(input)
  }
}

@Module({ controllers: [CatalogController, AdminCatalogController], providers: [CatalogService] })
export class CatalogModule {}
