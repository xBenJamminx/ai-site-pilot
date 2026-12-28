const tall = { minHeight: '90vh' };

export default function Home() {
  return (
    <main>
      <h1>Acme Studio</h1>
      <section id="plans" style={tall}><h2>Plans</h2><p>Starter is $9 a month. Pro is $29 a month.</p></section>
      <section id="contact" style={tall}><h2>Contact</h2><p>hello@acme.example</p></section>
    </main>
  );
}
