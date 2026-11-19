import Layout from '../components/Layout';
import { Link } from '../lib/router';
import SpiritBoard from '../visuals/SpiritBoard';

export default function NotFound() {
  return (
    <Layout title="Lost in the ether">
      <div className="page page-error">
        <div className="error-board">
          <SpiritBoard target="NO" />
        </div>
        <p className="eyebrow">404</p>
        <h1 className="h1">
          The spirits say <em>no</em>
        </h1>
        <p className="lede-small">There is nothing at this address. The board pointed us back to the start.</p>
        <div className="btn-row">
          <Link to="/" className="btn btn-primary">
            Return home
          </Link>
          <Link to="/tour" className="btn btn-ghost">
            Take the tour
          </Link>
        </div>
      </div>
    </Layout>
  );
}
