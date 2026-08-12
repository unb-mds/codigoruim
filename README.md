# Visualizador STL — WebGL

Visualizador de arquivos **STL** que roda inteiramente no navegador, sem build e sem
servidor. Abra um `.stl` (binário ou ASCII), gire, mova e inspecione o modelo 3D.

Nenhum arquivo é enviado para lugar nenhum: a leitura acontece no seu computador,
via `FileReader`, e a renderização usa WebGL através do [three.js](https://threejs.org).

## Recursos

- **Leitura de STL binário e ASCII** com parser próprio ([`js/stl-parser.js`](js/stl-parser.js)),
  incluindo a extensão de cor por face do VisCAM/SolidView (`COLOR=` no cabeçalho).
- **Três modos de interação**: orbitar a câmera, arrastar o modelo pelo espaço e
  girar o modelo em torno do próprio centro.
- **Estatísticas da malha**: número de triângulos e vértices, dimensões, volume
  (soma de tetraedros com sinal) e área de superfície.
- Wireframe, sombreamento suave (recalcula normais fundindo vértices coincidentes),
  cor do material, grade adaptativa, eixos, caixa envolvente e sombra projetada.
- Conversão **Z-up → Y-up**, já que STLs de CAD costumam usar Z como eixo vertical.
- Arrastar e soltar, atalhos de teclado, exportação da vista em PNG e tela cheia.
- Layout responsivo, com painel recolhível no celular.

## Como usar

Abra a página e arraste um arquivo `.stl`, ou clique em **Abrir arquivo STL**.
Sem nenhum arquivo, um nó toroidal é gerado na hora para servir de exemplo.

### Atalhos

| Tecla | Ação |
| --- | --- |
| `O` | Abrir arquivo |
| `F` | Enquadrar o modelo |
| `R` | Restaurar posição e rotação |
| `W` | Wireframe |
| `G` | Grade |
| `B` | Caixa envolvente |
| `1` `2` `3` | Modo órbita / mover / girar |
| `Espaço` | Rotação automática |

### Carregar um modelo por URL

Passe o parâmetro `model` na query string:

```
https://SEU-USUARIO.github.io/SEU-REPO/?model=modelos/peca.stl
```

O caminho pode ser relativo (um arquivo dentro do próprio repositório) ou absoluto.
URLs de outro domínio só funcionam se o servidor de origem enviar os cabeçalhos CORS.

## Rodar localmente

O projeto usa módulos ES e um `importmap`, então precisa ser servido por HTTP —
abrir o `index.html` com `file://` não funciona.

```sh
python3 -m http.server 8000
# depois acesse http://localhost:8000
```

## Publicar no GitHub Pages

O repositório já é o próprio site: não há etapa de build.

```sh
git init
git add .
git commit -m "Visualizador STL em WebGL"
git branch -M main
git remote add origin https://github.com/SEU-USUARIO/SEU-REPO.git
git push -u origin main
```

Depois, em **Settings → Pages** do repositório, escolha uma das opções:

- **Deploy from a branch** — selecione `main` e a pasta `/ (root)`. É o caminho mais
  simples e não exige mais nada.
- **GitHub Actions** — o workflow em [`.github/workflows/deploy.yml`](.github/workflows/deploy.yml)
  publica automaticamente a cada `push` na `main`.

Em poucos minutos o site fica disponível em
`https://SEU-USUARIO.github.io/SEU-REPO/`.

Todos os caminhos internos são relativos (`./css/…`, `./js/…`), então o site funciona
tanto na raiz de um domínio quanto num subdiretório `/SEU-REPO/`.

## Estrutura

```
index.html            marcação e importmap do three.js
css/style.css         tema escuro, painel lateral, layout responsivo
js/main.js            cena, luzes, controles, interface
js/stl-parser.js      leitura de STL binário/ASCII e cálculo de volume e área
js/demo-model.js      gera o STL de exemplo em memória
.github/workflows/    publicação opcional via GitHub Actions
```

## Dependências

Apenas o [three.js](https://threejs.org) `0.160.0`, carregado do CDN jsDelivr pelo
`importmap` do `index.html`. Para deixar o projeto totalmente offline, baixe
`three.module.js` e os módulos usados de `examples/jsm/` para uma pasta `vendor/` e
aponte o `importmap` para lá.

## Limitações conhecidas

- O formato STL não registra unidades; as medidas assumem **milímetros**.
- O volume só é fisicamente correto para malhas fechadas (*watertight*) e com as
  normais orientadas de forma consistente.
- Arquivos muito grandes (acima de ~10 milhões de triângulos) podem esgotar a
  memória da aba antes de renderizar.

## Licença

Ainda não definida — não há arquivo `LICENSE` no repositório. Sem ele, o padrão
legal é "todos os direitos reservados". Adicione um (MIT é a escolha usual para
projetos assim) se a intenção for permitir reuso.
