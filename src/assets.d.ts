declare module "*.json" {
  const value: unknown
  export default value
}
declare module "*.svg?raw" {
  const text: string
  export default text
}
declare module "*.css"
