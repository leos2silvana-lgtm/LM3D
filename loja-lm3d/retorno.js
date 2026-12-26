// Páginas de retorno do Mercado Pago: confere o pagamento no servidor
// e só mostra download quando ele confirma "approved".
(function () {
  const caixa = document.getElementById('resultado');
  const params = new URLSearchParams(location.search);
  const paymentId = params.get('payment_id') || params.get('collection_id');
  const zap = 'https://wa.me/5535998257941';

  function mostrar(html) { caixa.innerHTML = html; }
  function suporte(extra) {
    return '<p style="margin-top:16px;color:#b7c9bb">' + (extra || '') +
      ' Qualquer problema, chama no <a href="' + zap + '" target="_blank" rel="noopener">WhatsApp</a> ' +
      'que a gente resolve na hora. 💚</p>';
  }

  if (!paymentId) {
    mostrar('<h2>Não achei o pagamento aqui 🤔</h2>' +
      '<p>Se você acabou de pagar, espera uns segundinhos e atualiza a página.</p>' + suporte());
    return;
  }

  let tentativas = 0;
  async function conferir() {
    tentativas++;
    try {
      const r = await fetch('/api/pedido?payment_id=' + encodeURIComponent(paymentId));
      const dados = await r.json();
      if (r.ok && dados.status === 'approved' && dados.downloads.length) {
        mostrar('<h2>Pagamento confirmado! 🎉</h2>' +
          '<p>Pedido <b>' + dados.pedido + '</b> — seu arquivo já tá liberado, ' +
          'marcado com sua identificação. Baixa aí:</p>' +
          dados.downloads.map(d =>
            '<a class="btn" style="margin-top:14px" href="' + d.url + '">⬇️ Baixar ' + d.arquivo + '</a>'
          ).join('') +
          '<p style="margin-top:14px;color:#b7c9bb">O link vale por 72 horas — ' +
          'se expirar, é só voltar nesta página. Licença: pode vender a peça impressa; ' +
          'o arquivo digital não pode ser repassado.</p>' + suporte('Quando imprimir, manda foto da peça pra gente repostar! 🖨️'));
        return;
      }
      if (r.ok && (dados.status === 'pending' || dados.status === 'in_process' ||
                   (dados.status === 'approved' && !dados.downloads.length))) {
        mostrar('<h2>Pagamento em análise ⏳</h2>' +
          '<p>Pedido <b>' + dados.pedido + '</b>. Assim que o Mercado Pago confirmar, ' +
          'o download aparece aqui automaticamente — deixa a página aberta, ' +
          'não precisa atualizar. O link também vai pro seu e-mail.</p>' + suporte());
      } else if (r.ok) {
        mostrar('<h2>Pagamento não aprovado 😕</h2>' +
          '<p>Pedido <b>' + dados.pedido + '</b> (' + dados.status + '). ' +
          'Nenhum arquivo foi liberado. Você pode tentar de novo na loja, com outro meio de pagamento.</p>' +
          '<a class="btn" style="margin-top:14px" href="/">Voltar pra loja</a>' + suporte());
        return;
      } else {
        mostrar('<h2>Conferindo seu pagamento… 🔎</h2><p>Só um instante.</p>' + suporte());
      }
    } catch (e) {
      mostrar('<h2>Conferindo seu pagamento… 🔎</h2><p>Só um instante.</p>' + suporte());
    }
    // Pix pode demorar alguns minutos pra confirmar: confere a cada 5s
    // por ~10 min, sem o cliente precisar atualizar a página.
    if (tentativas < 120) setTimeout(conferir, 5000);
    else mostrar('<h2>Ainda conferindo… ⏳</h2><p>Seu pagamento pode levar mais um ' +
      'pouquinho pra confirmar. O link de download também chega no seu e-mail ' +
      'assim que aprovar — ou atualiza esta página daqui a pouco.</p>' + suporte());
  }
  mostrar('<h2>Conferindo seu pagamento… 🔎</h2><p>Só um instante.</p>');
  conferir();
})();
