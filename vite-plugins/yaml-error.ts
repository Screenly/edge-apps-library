/**
 * yaml's message quotes the lines around the error, which can hold a secret,
 * so keep only the first line.
 */
export function yamlErrorReason(error: unknown): string {
  if (!(error instanceof Error)) return 'Unknown error'
  const [reason] = error.message.split('\n')
  return reason.replace(/:$/, '')
}
