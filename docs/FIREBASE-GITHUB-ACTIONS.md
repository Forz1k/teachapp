# Публикация правил Realtime Database из GitHub

Это отдельный ручной процесс для `Forz1k/teachapp` и рабочей RTDB проекта `teachapp-96626`. Обычные PR, тесты, Pages и релизы не запускают публикацию. Первый поддержанный сценарий добавляет только `publicTeams/$uid/$slug/match/timeout` из проверенного файла правил; если в рабочей базе уже есть отличающийся узел, workflow остановится. Для следующих видов изменений добавляйте отдельную проверяемую операцию через PR.

## 1. Закрой доступ к деплою на GitHub

В репозитории: **Settings → Environments → New environment → `firebase-production`**. В **Deployment branches and tags** разреши только ветку `main`. Включи **Required reviewers** и добавь себя или второго доверенного владельца. Если проверяешь один и сам запускаешь workflow, не включай **Prevent self-review**, иначе GitHub потребует другого проверяющего. Включи защиту `main` от прямых push, если её ещё нет. Не настраивай доступ Google, пока эти ограничения не включены.

## 2. Создай ограниченный доступ без постоянного ключа

Открой Cloud Shell или Bash с `gcloud` под владельцем проекта. Перед запуском убедись, что проект в консоли Firebase именно `teachapp-96626`. Команды создают служебный аккаунт и отдельного OIDC-провайдера; они не меняют правила и не обращаются к данным базы. Если имя уже занято, сначала проверь существующий ресурс, а не переиспользуй его вслепую.

```bash
set -euo pipefail
PROJECT=teachapp-96626
POOL=teachapp-github-rtdb
PROVIDER=teachapp-rtdb
SA=teachapp-rtdb-deployer
ROLE=teachappRtdbRulesDeploy
REPO_ID=1456225721
NUMBER="$(gcloud projects describe "$PROJECT" --format='value(projectNumber)')"
SA_EMAIL="$SA@$PROJECT.iam.gserviceaccount.com"

gcloud services enable iam.googleapis.com iamcredentials.googleapis.com sts.googleapis.com \
  --project="$PROJECT"
gcloud iam service-accounts create "$SA" --display-name='TeachApp RTDB rules deployer' \
  --project="$PROJECT"
gcloud iam roles create "$ROLE" --project="$PROJECT" --title='TeachApp RTDB rules deployment' \
  --permissions=firebasedatabase.instances.get,firebasedatabase.instances.update --stage=GA
gcloud projects add-iam-policy-binding "$PROJECT" \
  --member="serviceAccount:$SA_EMAIL" --role="projects/$PROJECT/roles/$ROLE"

gcloud iam workload-identity-pools create "$POOL" --project="$PROJECT" \
  --location=global --display-name='TeachApp GitHub RTDB'
gcloud iam workload-identity-pools providers create-oidc "$PROVIDER" \
  --project="$PROJECT" --location=global --workload-identity-pool="$POOL" \
  --display-name='TeachApp production rules workflow' \
  --issuer-uri=https://token.actions.githubusercontent.com \
  --attribute-mapping='google.subject=assertion.sub,attribute.repository_id=assertion.repository_id' \
  --attribute-condition="assertion.repository_id == '$REPO_ID' && assertion.ref == 'refs/heads/main' && assertion.environment == 'firebase-production' && assertion.event_name == 'workflow_dispatch' && assertion.workflow_ref == 'Forz1k/teachapp/.github/workflows/firebase-rules-production.yml@refs/heads/main'"
gcloud iam service-accounts add-iam-policy-binding "$SA_EMAIL" --project="$PROJECT" \
  --role=roles/iam.workloadIdentityUser \
  --member="principalSet://iam.googleapis.com/projects/$NUMBER/locations/global/workloadIdentityPools/$POOL/attribute.repository_id/$REPO_ID"

printf 'FIREBASE_WIF_PROVIDER=%s\n' "projects/$NUMBER/locations/global/workloadIdentityPools/$POOL/providers/$PROVIDER"
printf 'FIREBASE_RULES_DEPLOYER=%s\n' "$SA_EMAIL"
```

Эта роль **не** даёт права владельца проекта, но Firebase связывает `instances.update` с чтением и записью данных RTDB. Поэтому не выдавай роль другим аккаунтам и не отключай ограничения OIDC. Не создавай JSON-ключ служебного аккаунта. Для экстренной остановки убери привязку `roles/iam.workloadIdentityUser` или отключи провайдер.

## 3. Настрой защищённую резервную копию

На своём компьютере создай пару ключей и сохрани закрытый ключ в надёжном месте:

```bash
umask 077
openssl genpkey -algorithm RSA -pkeyopt rsa_keygen_bits:3072 -out teachapp-rules-backup-private.pem
openssl pkey -in teachapp-rules-backup-private.pem -pubout -out teachapp-rules-backup-public.pem
```

В **Settings → Environments → firebase-production → Environment variables** добавь:
- `FIREBASE_WIF_PROVIDER` и `FIREBASE_RULES_DEPLOYER` из вывода команд.
- `FIREBASE_RULES_BACKUP_PUBLIC_KEY`: полный текст **публичного** PEM (без кавычек, включая заголовок и подпись). Закрытый ключ не загружай в GitHub, Cloud Shell или чат.

## 4. Проверь подключение, затем при необходимости примени правила

1. Сначала workflow и правила тайм-аута из [PR №257](https://github.com/Forz1k/teachapp/pull/257) должны попасть в `main`. Иначе preflight остановится до входа в Google. Само объединение PR ничего не публикует в Firebase.
2. **Actions → Firebase RTDB rules (manual) → Run workflow → main → plan.** Сверь предлагаемый узел в Summary и одобри окружение. `plan` читает только правила, показывает два отпечатка и сохраняет зашифрованную копию. Данные матчей не считываются.
3. Только когда решишь публиковать, запусти **apply** и укажи оба отпечатка из плана. Одобри окружение. Процесс повторно создаст зашифрованный бэкап, сверит отпечатки перед записью и проверит результат чтением. Если правила поменялись, он остановится. Если нужный узел уже есть, записи не будет.
4. Во время запуска **apply** не редактируй правила вручную. RTDB принимает весь документ правил; повторное сравнение сокращает окно гонки, но не гарантирует атомарное сравнение и запись. Если запрос завершился с неизвестным результатом, сначала запусти новый `plan`, не повторяй запись вслепую.
5. Скачай нужный зашифрованный бэкап из **Artifacts** (хранится 7 дней). Для восстановления сначала локально расшифруй его, просмотри diff с текущими правилами и лишь потом решай, что откатывать. Команда не обращается к Firebase:

```bash
node tools/firebase-rules-deploy.mjs decrypt rules-backup.encrypted.json \
  teachapp-rules-backup-private.pem rules-before.json
```

При первом подключении начни только с `plan`. Успешный прогон тестов в GitHub не подтверждает, что реальный OIDC-доступ уже настроен.

Источники: [Google Cloud WIF](https://docs.cloud.google.com/iam/docs/workload-identity-federation-with-deployment-pipelines), [права Firebase](https://firebase.google.com/docs/projects/iam/permissions/#realtime-database), [RTDB Rules REST](https://firebase.google.com/docs/database/rest/app-management), [GitHub environments](https://docs.github.com/en/actions/how-tos/deploy/configure-and-manage-deployments/manage-environments).
