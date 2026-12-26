import Dashboard from './dashboard'
import { demo, demoProducts } from './demo'

export default function DemoWorkspace() {
  return <Dashboard demoSnapshot={demo} demoProducts={demoProducts} />
}
