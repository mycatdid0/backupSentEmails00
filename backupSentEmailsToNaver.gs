
function backupSentEmailsToNaver() {
  var labelName = "SentBackup"; // 중복 방지를 위한 Gmail 레이블 이름
  var backupPrefix = "SentBackup"; // 검색용 순수 키워드

  // 본인 계정 및 등록된 발신 별칭 목록을 가져옵니다.
  var ownEmails = [Session.getEffectiveUser().getEmail()]
    .concat(GmailApp.getAliases())
    .map(function(email) {
      return email.trim().toLowerCase();
    });

  // 1. Gmail에 백업용 레이블이 없으면 자동 생성합니다.
  var label = GmailApp.getUserLabelByName(labelName);
  if (!label) {
    label = GmailApp.createLabel(labelName);
  }

  // 2. 어제 날짜를 계산하여 'YYYY/MM/DD' 포맷 문자열 생성
  var d = new Date();
  d.setDate(d.getDate() - 1);
  d.setHours(0, 0, 0, 0);

  var year = d.getFullYear();
  var month = ('0' + (d.getMonth() + 1)).slice(-2);
  var day = ('0' + d.getDate()).slice(-2);
  var dateStr = year + '/' + month + '/' + day;

  // 3. 검색 쿼리: 대괄호가 없는 키워드(SentBackup)로 중복 방지 필터링
  var searchQuery = 'label:sent -label:"' + labelName + '" -subject:"' + backupPrefix + '" after:' + dateStr;
  var threads = GmailApp.search(searchQuery, 0, 10);

  // 전체 실행 결과 집계를 위한 변수
  var totalMessages = 0;
  var totalSent = 0;
  var totalFailed = 0;

  // 검색 조건 및 검색된 전체 스레드 개수 기록
  Logger.log("========== 백업 시작 ==========");
  Logger.log("검색 조건: " + searchQuery);
  Logger.log("검색된 스레드 개수: " + threads.length);

  if (threads.length === 0) {
    Logger.log("처리할 새로운 메일이 없습니다.");
    return; // 처리할 새로운 메일이 없으면 종료
  }

  // 4. 검색된 스레드를 순회하며 각각의 모든 메시지를 검사하고 조건에 맞는 메시지를 발신자 자신에게 전송
  for (var i = 0; i < threads.length; i++) {
    var messages = threads[i].getMessages();

    // 현재 스레드의 실행 결과 집계를 위한 변수
    var threadSent = 0;
    var threadFailed = 0;
    totalMessages += messages.length;

    // 현재 스레드의 번호, 제목 및 전체 메시지 개수 기록
    Logger.log("----------------------------------------");
    Logger.log("[스레드 " + (i + 1) + "/" + threads.length + "] " +
               threads[i].getFirstMessageSubject());
    Logger.log("스레드 내 전체 메시지 개수: " + messages.length);

    // 스레드 내 백업 대상 메시지 존재 여부 및 처리 성공 여부
    var hasTargetMessage = false;
    var allProcessed = true;

    // 스레드 내 모든 메시지를 순회
    for (var j = 0; j < messages.length; j++) {
      var msg = messages[j]; // 개별 메시지 선택

      // 상세 메타데이터 추출
      var from = msg.getFrom();
      var recipient = msg.getTo();
      var cc = msg.getCc();
      var bcc = msg.getBcc();
      var sendDate = msg.getDate();

      // 발신자 정보에서 순수 이메일 주소 추출
      var fromEmail = (from.match(/<([^>]+)>/) || [null, from])[1].trim();

      // 발신자가 본인 계정 또는 등록된 발신 별칭인지 확인
      // 상대방이 발송한 메시지인 경우 백업하지 않음
      if (ownEmails.indexOf(fromEmail.toLowerCase()) === -1) {
        Logger.log("본인이 발송한 메일이 아니므로 제외 (ID: " + msg.getId() + "): " + fromEmail);
        continue;
      }

      // 개별 메시지의 발송 날짜 확인
      // 어제 00:00:00 이전에 발송된 메시지는 백업하지 않음
      if (sendDate.getTime() < d.getTime()) {
        continue;
      }

      // 개별 메시지의 제목 확인
      // 이미 백업용으로 생성된 메시지는 다시 백업하지 않음
      if (msg.getSubject().indexOf("[" + backupPrefix + "]") === 0) {
        continue;
      }

      hasTargetMessage = true;

      // 수신(To), 참조(Cc), 숨은참조(Bcc) 중 발신자 자신의 메일 주소가 포함된 경우 포워딩 제외
      var targetSelf = fromEmail.toLowerCase();
      var hasSelfInRecipients =
        (recipient && recipient.toLowerCase().indexOf(targetSelf) !== -1) ||
        (cc && cc.toLowerCase().indexOf(targetSelf) !== -1) ||
        (bcc && bcc.toLowerCase().indexOf(targetSelf) !== -1);

      if (hasSelfInRecipients) {
        continue;
      }

      var subject = "[" + backupPrefix + "] " + msg.getSubject();

      // 텍스트 버전 본문 구성
      var body = "보낸사람: " + from + "\n" +
                 "수신자: " + recipient + "\n";
      if (cc) { body += "참조: " + cc + "\n"; }
      if (bcc) { body += "숨은참조: " + bcc + "\n"; }
      body += "보낸 시각: " + sendDate + "\n\n----------------------------------------\n\n" + msg.getPlainBody();

      // 5. HTML 본문 용량 제한 설정 (임계점 50,000자 유지 및 초과 시 잘라내기 적용)
      var rawHtml = msg.getBody();
      var maxHtmlLength = 50000;

      var htmlBody = "<div style='background:#f9f9f9; padding:12px; margin-bottom:15px; border-left:4px solid #1a73e8; font-family:sans-serif; font-size:13px; line-height:1.6;'>" +
                     "<strong>보낸사람:</strong> " + from + "<br>" +
                     "<strong>수신자(To):</strong> " + recipient + "<br>";

      if (cc) {
        htmlBody += "<strong>참조(Cc):</strong> " + cc + "<br>";
      }
      if (bcc) {
        htmlBody += "<strong>숨은참조(Bcc):</strong> " + bcc + "<br>";
      }

      htmlBody += "<strong>보낸시각:</strong> " + sendDate + "</div>";

      if (rawHtml.length > maxHtmlLength) {
        // 50,000자를 초과할 경우, 초과분을 자르고 안내 박스 추가
        htmlBody += rawHtml.substring(0, maxHtmlLength) +
                    "<br><br><div style='color:#c5221f; font-weight:bold; padding:10px; background:#fff1f0; border:1px solid #ffa39e;'>" +
                    "[안내] 원본 HTML 본문 용량이 50,000자를 초과하여 일부가 생략되었습니다. 전체 내용은 원본 메일을 확인하세요." +
                    "</div>";
      } else {
        htmlBody += rawHtml;
      }

      try {
        // 발신자 자신에게 메일 발송 (수신메일이 자동으로 포워딩되기 때문)
        GmailApp.sendEmail(fromEmail, subject, body, {
          htmlBody: htmlBody
        });

        // 백업 메일 발송 성공 개수 집계
        threadSent++;
        totalSent++;

        // 백업 메일 발송 성공 로그 기록
        Logger.log("[발송 성공] 스레드 " + (i + 1) + "/" + threads.length +
                   ", 메시지 " + (j + 1) + "/" + messages.length);
        Logger.log("  제목: " + subject);
        Logger.log("  원본 발신자: " + from);
        Logger.log("  백업 수신자: " + fromEmail);
        Logger.log("  원본 발송 시각: " + sendDate);
        Logger.log("  메시지 ID: " + msg.getId());

      } catch (e) {
        // 전송 중 다른 에러 발생 시 로그 기록 후 다음 메시지로 진행
        Logger.log("메일 전송 실패 (ID: " + msg.getId() + "): " + e.message);
        allProcessed = false;

        // 백업 메일 발송 실패 개수 집계
        threadFailed++;
        totalFailed++;
      }
    }

    // 정상 발송된 경우에만 원본 스레드에 백업 완료 레이블 부착
    // 본인이 수신자에 포함되어 백업이 불필요한 메시지도 정상 처리로 간주
    if (hasTargetMessage && allProcessed) {
      threads[i].addLabel(label);
      Logger.log("SentBackup 레이블 부착 완료");
    }

    // 현재 스레드의 처리 결과 기록
    Logger.log("[스레드 " + (i + 1) + " 처리 결과]" +
               " 전체: " + messages.length +
               "통, 발송 성공: " + threadSent +
               "통, 발송 실패: " + threadFailed +
               "통, 제외: " + (messages.length - threadSent - threadFailed) + "통");
  }

  // 전체 실행 결과 요약 기록
  Logger.log("========== 백업 결과 ==========");
  Logger.log("전체 스레드: " + threads.length + "개");
  Logger.log("전체 메시지: " + totalMessages + "통");
  Logger.log("발송 성공: " + totalSent + "통");
  Logger.log("발송 실패: " + totalFailed + "통");
  Logger.log("발송 제외: " + (totalMessages - totalSent - totalFailed) + "통");
  Logger.log("========== 백업 종료 ==========");
}
