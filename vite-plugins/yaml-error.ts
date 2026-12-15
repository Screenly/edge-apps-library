import YAML from 'yaml'

/**
 * yaml's messages quote the file, even on their first line
 * (`Block scalar header includes extra characters: |<secret>`), and the file
 * can hold secrets, so describe a YAML error by its code and position only.
 */
export function yamlErrorReason(error: unknown): string {
  if (!(error instanceof Error)) return 'Unknown error'
  // Errors from toJS (`Excessive alias count…`) don't quote the file.
  if (!(error instanceof YAML.YAMLError)) return error.message.split('\n')[0]
  const code = error.code.toLowerCase().replaceAll('_', ' ')
  const reason = code.charAt(0).toUpperCase() + code.slice(1)
  const [position] = error.linePos ?? []
  if (!position) return reason
  return `${reason} at line ${position.line}, column ${position.col}`
}
