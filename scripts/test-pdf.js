const fs = require('fs');
const path = require('path');
const PDFLib = require('../lib/pdf-lib.min.js');
const { fillSolarServicesPdf } = require('../src/pdf-filler');

async function main() {
  const templatePath = path.join(__dirname, '..', 'assets', 'solar-services-form.pdf');
  const templateBytes = fs.readFileSync(templatePath);

  const sampleData = {
    referenceNumber: 'IMR-0000-4228',
    bridgeSelect: 'Yes',
    systemType: 'Solar + Battery',
    installationTeam: 'HT Electrical',
    saleBy: 'Alex Pham',
    recommendedBy: 'Google Referral',
    date: '08/12/2026',

    homeOwnerName: 'Thi Thu Hong Pham',
    clientName: 'Thi Thu Hong Pham',
    phoneNumber: '0452532130',
    dateOfBirth: '15/06/1982',
    driverLicenceNo: '24568910',
    driverLicenceExpiry: '08/2029',
    email: 'juliepham0111@gmail.com',

    houseType: 'Single Storey',
    propertyType: 'Residential',
    landTitleType: 'Torrens',
    landZoning: 'Urban',
    roofType: 'Tiles',
    roofTypeOther: '',
    difficulty: 'Easy',
    installationAddress: '291 Polding St, Fairfield West NSW 2165',
    installationDate: '18/12/2026',
    roughIn: '15/12/2026',

    nameOnBill: 'Thi Thu Hong Pham',
    electricityDistributor: 'Endeavour Energy',
    electricityDistributorOther: '',
    electricityRetailer: 'Origin',
    nmi: '43100981840',
    existingPhases: '1',
    proposedPhases: 'Single Phase',
    smartMeter: 'Y',
    newBuild: 'N',
    offPeakHotWater: 'N',
    switchboardUpgrade: 'Y',
    mainCable: 'Overhead',

    totalPanels: '24',
    systemSize: '11.4',
    panelModel1: 'Jinko Solar Tiger Neo III JKM475N-48QL6-DB 475W',
    totalInverters: '1',
    batteryStorage: 'FoxESS EQ5500-L7 (38.22kWh)',
    inverterBrand1: 'FoxESS',
    inverterBrand2: 'Sungrow',
    inverterModel1: 'Power Cube PQ1-10.0 (10kW)',
    inverterModel2: 'SH5.0RS (5kW)',
    totalPrice: '$17,780',
    finance: 'N',
    stockOrdered: 'Y',
    extraByAlex:
      'Battery away from MSB; Blackout Protection / Full house / AirGate 1 Phase $700 / Replace 9 x RCBO Type A Circuits $900 / Replace main switch 63A $100 / New 18-pole enclosure $100 / New Services fuses 80amp $100',
  };

  const outBytes = await fillSolarServicesPdf(templateBytes, sampleData, PDFLib);
  const outPdfPath = '/tmp/sss-filled-test.pdf';
  fs.writeFileSync(outPdfPath, outBytes);
  console.log('Generated:', outPdfPath, outBytes.length, 'bytes');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
