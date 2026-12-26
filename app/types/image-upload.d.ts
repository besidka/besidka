export interface ImageUploadInput {
  file: File
  isCropped: boolean
  onProgress: (percent: number) => void
}
