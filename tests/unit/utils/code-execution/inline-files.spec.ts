import { describe, expect, it } from 'vitest'
import {
  codeReadsInlineInputImage,
  createInlineFileNamer,
  readInlineFileChunk,
  resolveInlineRunFiles,
} from '~~/server/utils/code-execution/inline-files'

const png = (base64: string) => ({ mediaType: 'image/png', base64 })
const csv = (base64: string) => ({ mediaType: 'text/csv', base64 })

function resolve(
  code: string,
  files: { mediaType: string, base64: string }[],
) {
  return resolveInlineRunFiles({
    files,
    code,
    runId: 'call',
    namer: createInlineFileNamer(),
  }).map(ref => [ref.filename, ref.base64])
}

describe('readInlineFileChunk', () => {
  it('reads the bytes and the type of a data URL', () => {
    expect(readInlineFileChunk({
      type: 'file',
      mediaType: 'image/png',
      url: 'data:image/png;base64,AAAA',
    })).toEqual({ mediaType: 'image/png', base64: 'AAAA' })
  })

  it('ignores saved files, other chunks and data that is not base64', () => {
    expect(readInlineFileChunk({ type: 'file', url: '/files/a.png' }))
      .toBeNull()
    expect(readInlineFileChunk({ type: 'text-delta' })).toBeNull()
    expect(readInlineFileChunk({
      type: 'file',
      url: 'data:text/plain,hello',
    })).toBeNull()
  })
})

describe('resolveInlineRunFiles', () => {
  it('names files that come back newest first by the order the code writes them', () => {
    expect(resolve(
      'a.savefig("a.png")\nplt.close()\nb.savefig("b.png")\n'
      + 'open("t.csv", "w").write("x")',
      [csv('T'), png('B'), png('A')],
    )).toEqual([['a.png', 'A'], ['b.png', 'B'], ['t.csv', 'T']])
  })

  it('drops the open copy of a saved figure, equal or at another resolution', () => {
    const code = 'plt.figure(figsize=(4, 3))\n'
      + 'plt.savefig("c.png", dpi=200)\nplt.show()\nplt.close()'

    expect(resolve(code, [png('SMALL'), png('SAVED')]))
      .toEqual([['c.png', 'SAVED']])
    expect(resolve('plt.savefig("c.png")', [png('SAVED'), png('SAVED')]))
      .toEqual([['c.png', 'SAVED']])
  })

  it('takes no name from a message or a file check', () => {
    expect(resolve(
      'plt.figure()\nplt.savefig("dice.png")\n'
      + 'print("Bar chart saved as dice.png")',
      [png('SMALL'), png('SAVED')],
    )).toEqual([['dice.png', 'SAVED']])
    expect(resolve(
      'df.to_csv("squares.csv")\n'
      + 'print([f for f in os.listdir(".") if f.endswith((".csv", ".png"))])',
      [csv('T')],
    )).toEqual([['squares.csv', 'T']])
  })

  it('keeps a figure that was only shown', () => {
    expect(resolve(
      'plt.figure()\nplt.savefig("c.png")\nplt.figure()\nplt.show()',
      [png('SHOWN'), png('SAVED')],
    )).toEqual([['c.png', 'SAVED'], ['chart.png', 'SHOWN']])
    expect(resolve('plt.show()', [png('TWO'), png('ONE')]))
      .toEqual([['chart.png', 'ONE'], ['chart-2.png', 'TWO']])
  })

  it('uses neutral names when the code does not explain every file', () => {
    expect(resolve(
      'for n in x:\n  plt.savefig(f"{n}.png")\nplt.savefig("all.png")',
      [png('ALL'), png('ONE')],
    )).toEqual([['chart.png', 'ONE'], ['chart-2.png', 'ALL']])
    expect(resolve('df.to_csv(name + ".csv")', [csv('T')]))
      .toEqual([['file.csv', 'T']])
  })

  it('does not take the name of a file the code only reads', () => {
    expect(resolve(
      'pd.read_csv("in.csv")\nopen("raw.csv")\ndf.to_csv("out/sum.csv")',
      [csv('T')],
    )).toEqual([['sum.csv', 'T']])
  })

  it('leaves an unknown type without an extension, so it is refused later', () => {
    expect(resolve('', [{ mediaType: 'application/zip', base64: 'Z' }]))
      .toEqual([['file', 'Z']])
  })
})

describe('codeReadsInlineInputImage', () => {
  it('matches only an attached image', () => {
    expect(codeReadsInlineInputImage('Image.open("input_file_0.jpeg")'))
      .toBe(true)
    expect(codeReadsInlineInputImage('pd.read_csv("input_file_0.csv")'))
      .toBe(false)
  })
})
