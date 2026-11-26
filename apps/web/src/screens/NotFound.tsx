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
        <p className="lede-small">Nobody answers at this address. Knock on one of these doors instead.</p>
        <div className="btn-row">
          <Link to="/tour" className="btn btn-primary">
            Quick tour
          </Link>
          <Link to="/face" className="btn btn-ghost">
            Talk here
          </Link>
          <Link to="/pair" className="btn btn-ghost">
            Pair phones
          </Link>
        </div>
      </div>
    </Layout>
  );
}
