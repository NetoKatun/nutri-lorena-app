import { BadRequestException, Injectable, Module } from '@nestjs/common'
import { createReadStream, createWriteStream } from 'node:fs'
import type { Readable } from 'node:stream'
import { mkdir, rm, stat } from 'node:fs/promises'
import { extname, isAbsolute, resolve, sep } from 'node:path'
import { randomUUID } from 'node:crypto'
import { Env } from '../config/env.js'

type StoredFile = { stream: Readable; type: string; size: number }

@Injectable()
export class StorageService {
  constructor(private readonly env: Env) {}

  private async write(relativeDir: string, filename: string, buffer: Buffer) {
    const dir = resolve(this.env.STORAGE_DIR, relativeDir)
    await mkdir(dir, { recursive: true })
    const path = resolve(dir, filename)
    await new Promise<void>((done, fail) => {
      const stream = createWriteStream(path, { flags: 'w' })
      stream.on('finish', done)
      stream.on('error', fail)
      stream.end(buffer)
    })
    return `${relativeDir}/${filename}`
  }

  async savePdf(buffer: Buffer) {
    if (buffer.subarray(0, 5).toString('ascii') !== '%PDF-' || buffer.length > 60 * 1024 * 1024) {
      throw new BadRequestException('Envie um arquivo PDF válido de até 60 MB.')
    }
    return this.write('pdfs', `${randomUUID()}.pdf`, buffer)
  }

  async saveImage(buffer: Buffer) {
    const isPng = buffer.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
    const isJpeg = buffer.subarray(0, 3).equals(Buffer.from([255, 216, 255]))
    const isWebp = buffer.subarray(0, 4).toString('ascii') === 'RIFF' && buffer.subarray(8, 12).toString('ascii') === 'WEBP'
    if (!isPng && !isJpeg && !isWebp) throw new BadRequestException('Envie uma imagem JPG, PNG ou WebP válida.')
    if (buffer.length > 8 * 1024 * 1024) throw new BadRequestException('A imagem deve ter no máximo 8 MB.')
    const extension = isPng ? 'png' : isWebp ? 'webp' : 'jpg'
    return this.write('media', `${randomUUID()}.${extension}`, buffer)
  }

  async removePdf(relativePath: string) {
    await this.remove(relativePath)
  }

  async openPdf(relativePath: string): Promise<StoredFile | null> {
    return this.open(relativePath, 'application/pdf')
  }

  async openImage(relativePath: string): Promise<StoredFile | null> {
    const type = extname(relativePath).toLowerCase() === '.png'
      ? 'image/png'
      : extname(relativePath).toLowerCase() === '.webp'
        ? 'image/webp'
        : 'image/jpeg'
    return this.open(relativePath, type)
  }

  private async open(relativePath: string, type: string): Promise<StoredFile | null> {
    if (isAbsolute(relativePath) || relativePath.split('/').includes('..')) return null
    const path = resolve(this.env.STORAGE_DIR, ...relativePath.split('/'))
    const root = resolve(this.env.STORAGE_DIR)
    if (path !== root && !path.startsWith(root + sep)) return null
    try {
      const info = await stat(path)
      if (!info.isFile()) return null
      return { stream: createReadStream(path), type, size: info.size }
    } catch {
      return null
    }
  }

  private async remove(relativePath: string) {
    if (isAbsolute(relativePath) || relativePath.split('/').includes('..')) return
    const path = resolve(this.env.STORAGE_DIR, ...relativePath.split('/'))
    await rm(path, { force: true })
  }
}

@Module({ providers: [StorageService], exports: [StorageService] })
export class StorageModule {}
